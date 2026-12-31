// Millfly for Mac: a small native shell around the same web app, with direct USB serial access.
// Plain Objective-C, so one build runs on Intel and Apple silicon from macOS 11 up, without a bundled browser.
#import <Cocoa/Cocoa.h>
#import <WebKit/WebKit.h>
#import <UserNotifications/UserNotifications.h>
#import <UniformTypeIdentifiers/UniformTypeIdentifiers.h>
#import <IOKit/IOKitLib.h>
#import <IOKit/serial/IOSerialKeys.h>
#import <IOKit/serial/ioss.h>
#import <IOKit/usb/USBSpec.h>
#import <sys/ioctl.h>
#import <termios.h>
#import <fcntl.h>
#import <JavaScriptCore/JavaScriptCore.h>
#import <sys/socket.h>
#import <sys/un.h>
#import <sys/stat.h>

// ---------- serial port ----------
@interface Port : NSObject
@property (copy) NSString *path;
@property (copy) void (^onData)(NSData *);
@property (copy) void (^onClose)(void);
@end
@implementation Port {
  int _fd;
  dispatch_source_t _read;
  dispatch_queue_t _q;
  BOOL _open;
}
- (NSString *)open:(NSString *)path baud:(int)baud {
  _path = [path copy];
  _q = dispatch_queue_create("millfly.serial", dispatch_queue_attr_make_with_qos_class(DISPATCH_QUEUE_SERIAL, QOS_CLASS_USER_INTERACTIVE, 0));
  _fd = open(path.fileSystemRepresentation, O_RDWR | O_NOCTTY | O_NONBLOCK);
  if (_fd < 0) return errno == EBUSY ? @"Another program is using this port. Close it and try again." : @"The port could not be opened. Unplug the cable, plug it in again and retry.";
  if (ioctl(_fd, TIOCEXCL) == -1) { close(_fd); return @"Another program is using this port. Close it and try again."; }
  struct termios t;
  if (tcgetattr(_fd, &t) == -1) { close(_fd); return @"This is not a serial port."; }
  cfmakeraw(&t);
  t.c_cflag |= CS8 | CLOCAL | CREAD;
  t.c_cflag &= ~(PARENB | CSTOPB | CRTSCTS);
  t.c_cc[VMIN] = 0; t.c_cc[VTIME] = 0;
  cfsetspeed(&t, B115200);
  if (tcsetattr(_fd, TCSANOW, &t) == -1) { close(_fd); return @"The port refused its settings."; }
  speed_t speed = (speed_t)baud;
  if (baud != 115200 && ioctl(_fd, IOSSIOSPEED, &speed) == -1) { close(_fd); return @"This port does not support that USB speed."; }
  tcflush(_fd, TCIOFLUSH);
  _open = YES;
  _read = dispatch_source_create(DISPATCH_SOURCE_TYPE_READ, (uintptr_t)_fd, 0, _q);
  __weak Port *me = self;
  int fd = _fd;
  dispatch_source_set_event_handler(_read, ^{
    char buf[4096];
    ssize_t n = read(fd, buf, sizeof buf);
    Port *p = me;
    if (!p) return;
    if (n > 0) { if (p.onData) p.onData([NSData dataWithBytes:buf length:(NSUInteger)n]); }
    else if (n == 0 || (errno != EAGAIN && errno != EINTR)) [p failed]; // unplugged
  });
  dispatch_source_set_cancel_handler(_read, ^{ close(fd); });
  dispatch_resume(_read);
  return nil;
}
- (void)failed {
  if (!_open) return;
  _open = NO;
  dispatch_source_cancel(_read);
  if (self.onClose) self.onClose();
}
- (void)write:(NSData *)data {
  dispatch_async(_q, ^{
    if (!self->_open) return;
    const char *p = data.bytes;
    size_t left = data.length;
    int tries = 0;
    while (left && self->_open) {
      ssize_t n = write(self->_fd, p, left);
      if (n > 0) { p += n; left -= (size_t)n; tries = 0; }
      else if (n < 0 && (errno == EAGAIN || errno == EINTR) && tries++ < 1000) usleep(1000);
      else { [self failed]; return; }
    }
  });
}
- (void)close {
  self.onData = nil; self.onClose = nil;
  dispatch_sync(_q, ^{ if (self->_open) { self->_open = NO; dispatch_source_cancel(self->_read); } });
}
@end

static NSArray *listPorts(void) {
  NSMutableArray *out = [NSMutableArray array];
  CFMutableDictionaryRef match = IOServiceMatching(kIOSerialBSDServiceValue);
  CFDictionarySetValue(match, CFSTR(kIOSerialBSDTypeKey), CFSTR(kIOSerialBSDAllTypes));
  io_iterator_t it;
  if (IOServiceGetMatchingServices(MACH_PORT_NULL, match, &it) != KERN_SUCCESS) return out;
  io_object_t s;
  while ((s = IOIteratorNext(it))) {
    NSString *path = CFBridgingRelease(IORegistryEntryCreateCFProperty(s, CFSTR(kIOCalloutDeviceKey), kCFAllocatorDefault, 0));
    NSString *name = CFBridgingRelease(IORegistryEntrySearchCFProperty(s, kIOServicePlane, CFSTR("USB Product Name"), kCFAllocatorDefault, kIORegistryIterateRecursively | kIORegistryIterateParents));
    NSNumber *vid = CFBridgingRelease(IORegistryEntrySearchCFProperty(s, kIOServicePlane, CFSTR("idVendor"), kCFAllocatorDefault, kIORegistryIterateRecursively | kIORegistryIterateParents));
    IOObjectRelease(s);
    if (!path) continue;
    BOOL usb = vid != nil || [path containsString:@"usb"] || [path containsString:@"wch"] || [path containsString:@"SLAB"];
    [out addObject:@{ @"path": path, @"name": name.length ? name : path.lastPathComponent, @"usb": @(usb) }];
  }
  IOObjectRelease(it);
  return out;
}

// ---------- serves the bundled web app at millfly://app/ ----------
@interface Files : NSObject <WKURLSchemeHandler>
@end
@implementation Files
- (void)webView:(WKWebView *)v startURLSchemeTask:(id<WKURLSchemeTask>)task {
  NSURL *root = [[NSBundle mainBundle].resourceURL URLByAppendingPathComponent:@"web"].URLByStandardizingPath, *url = task.request.URL;
  NSString *path = url.path.length > 1 ? [url.path substringFromIndex:1] : @"index.html";
  NSURL *file = [root URLByAppendingPathComponent:path].URLByStandardizingPath;
  NSData *data = [file.path hasPrefix:[root.path stringByAppendingString:@"/"]] ? [NSData dataWithContentsOfURL:file] : nil;
  static NSDictionary *types;
  static dispatch_once_t once;
  dispatch_once(&once, ^{ types = @{ @"html": @"text/html; charset=utf-8", @"js": @"text/javascript; charset=utf-8", @"css": @"text/css; charset=utf-8", @"svg": @"image/svg+xml", @"json": @"application/json", @"ttf": @"font/ttf" }; });
  NSHTTPURLResponse *r = [[NSHTTPURLResponse alloc] initWithURL:url statusCode:data ? 200 : 404 HTTPVersion:@"HTTP/1.1"
    headerFields:@{ @"Content-Type": types[file.pathExtension] ?: @"application/octet-stream", @"Content-Length": [@(data.length) stringValue], @"Cache-Control": @"no-cache", @"Access-Control-Allow-Origin": @"millfly://app" }];
  [task didReceiveResponse:r];
  [task didReceiveData:data ?: [NSData data]];
  [task didFinish];
}
- (void)webView:(WKWebView *)v stopURLSchemeTask:(id<WKURLSchemeTask>)task {}
@end

// ---------- AI apps ----------
// An AI app starts this program with --mcp. That copy has no window: it speaks MCP on stdin and stdout, and passes each tool call
// to the open Millfly through a socket that only this user can reach. One line of JSON each way for every call.
static NSString *socketPath(void) {
  NSString *dir = [NSSearchPathForDirectoriesInDomains(NSApplicationSupportDirectory, NSUserDomainMask, YES).firstObject stringByAppendingPathComponent:[NSBundle mainBundle].bundleIdentifier ?: @"millfly"];
  [NSFileManager.defaultManager createDirectoryAtPath:dir withIntermediateDirectories:YES attributes:@{ NSFilePosixPermissions: @0700 } error:nil];
  return [dir stringByAppendingPathComponent:@"ai.sock"];
}
static BOOL address(struct sockaddr_un *a) {
  const char *p = socketPath().fileSystemRepresentation;
  memset(a, 0, sizeof *a); a->sun_family = AF_UNIX;
  return strlcpy(a->sun_path, p, sizeof a->sun_path) < sizeof a->sun_path;
}
static NSData *readLine(int fd, NSUInteger most) {
  NSMutableData *d = [NSMutableData data];
  char buf[65536];
  while (d.length < most) {
    ssize_t n = read(fd, buf, sizeof buf);
    if (n < 0 && errno == EINTR) continue;
    if (n <= 0) return nil;
    char *end = memchr(buf, '\n', (size_t)n);
    [d appendBytes:buf length:end ? (NSUInteger)(end - buf) : (NSUInteger)n];
    if (end) return d;
  }
  return nil;
}
static BOOL writeLine(int fd, NSData *data) {
  NSMutableData *d = [data mutableCopy];
  [d appendBytes:"\n" length:1];
  const char *p = d.bytes;
  size_t left = d.length;
  while (left) { ssize_t n = write(fd, p, left); if (n > 0) { p += n; left -= (size_t)n; } else if (errno != EINTR) return NO; }
  return YES;
}
/// The open Millfly's side: waits for tool calls.
@interface Door : NSObject
@property (copy) void (^onCall)(NSDictionary *call, void (^done)(NSString *json));
@end
@implementation Door { dispatch_source_t _accept; }
- (NSString *)open {
  if (_accept) return nil;
  struct sockaddr_un a;
  if (!address(&a)) return @"The path of your home folder is too long.";
  int fd = socket(AF_UNIX, SOCK_STREAM, 0);
  unlink(a.sun_path);
  if (fd < 0 || bind(fd, (struct sockaddr *)&a, sizeof a) || chmod(a.sun_path, 0600) || listen(fd, 8)) { if (fd >= 0) close(fd); return @"The connection could not be prepared."; }
  fcntl(fd, F_SETFL, O_NONBLOCK);
  _accept = dispatch_source_create(DISPATCH_SOURCE_TYPE_READ, (uintptr_t)fd, 0, dispatch_get_main_queue());
  __weak Door *me = self;
  dispatch_source_set_event_handler(_accept, ^{ int c = accept(fd, NULL, NULL); if (c >= 0) [me serve:c]; });
  dispatch_source_set_cancel_handler(_accept, ^{ close(fd); });
  dispatch_resume(_accept);
  return nil;
}
- (void)serve:(int)c {
  uid_t uid; gid_t gid; int on = 1;
  struct timeval wait = { 10, 0 };
  fcntl(c, F_SETFL, 0);
  setsockopt(c, SOL_SOCKET, SO_NOSIGPIPE, &on, sizeof on);
  setsockopt(c, SOL_SOCKET, SO_RCVTIMEO, &wait, sizeof wait);
  if (getpeereid(c, &uid, &gid) || uid != geteuid()) { close(c); return; }
  dispatch_queue_t q = dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0);
  dispatch_async(q, ^{
    NSData *d = readLine(c, 8 << 20);
    NSDictionary *call = d ? [NSJSONSerialization JSONObjectWithData:d options:0 error:nil] : nil;
    if (![call isKindOfClass:NSDictionary.class] || ![call[@"name"] isKindOfClass:NSString.class] || ![call[@"args"] isKindOfClass:NSDictionary.class]) { close(c); return; }
    dispatch_async(dispatch_get_main_queue(), ^{
      if (!self.onCall) { close(c); return; }
      self.onCall(call, ^(NSString *json) { dispatch_async(q, ^{ if (json) writeLine(c, [json dataUsingEncoding:NSUTF8StringEncoding]); close(c); }); });
    });
  });
}
- (void)close { if (!_accept) return; dispatch_source_cancel(_accept); _accept = nil; unlink(socketPath().fileSystemRepresentation); }
@end
/// The AI app's side. The protocol itself is in web/mcp/server.cjs.
static int serveMCP(void) {
  NSURL *dir = [[NSBundle mainBundle].resourceURL URLByAppendingPathComponent:@"web/mcp"];
  NSString *code = [NSString stringWithContentsOfURL:[dir URLByAppendingPathComponent:@"server.cjs"] encoding:NSUTF8StringEncoding error:nil], *tools = [NSString stringWithContentsOfURL:[dir URLByAppendingPathComponent:@"tools.json"] encoding:NSUTF8StringEncoding error:nil];
  JSContext *js = [JSContext new];
  js.exceptionHandler = ^(JSContext *c, JSValue *e) { fprintf(stderr, "Millfly: %s\n", e.toString.UTF8String); };
  [js evaluateScript:code];
  __block int open = 0;
  __block BOOL ended = NO;
  void (^leave)(void) = ^{ if (ended && !open) exit(0); };
  void (^ask)(NSString *, NSDictionary *, JSValue *) = ^(NSString *name, NSDictionary *args, JSValue *done) {
    NSData *call = [NSJSONSerialization dataWithJSONObject:@{ @"name": name, @"args": [args isKindOfClass:NSDictionary.class] ? args : @{} } options:0 error:nil];
    open++;
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
      struct sockaddr_un a;
      int fd = socket(AF_UNIX, SOCK_STREAM, 0), on = 1;
      setsockopt(fd, SOL_SOCKET, SO_NOSIGPIPE, &on, sizeof on);
      NSData *d = address(&a) && !connect(fd, (struct sockaddr *)&a, sizeof a) && writeLine(fd, call) ? readLine(fd, 64 << 20) : nil;
      close(fd);
      id r = d ? [NSJSONSerialization JSONObjectWithData:d options:0 error:nil] : nil;
      dispatch_async(dispatch_get_main_queue(), ^{ [done callWithArguments:@[ r ?: NSNull.null ]]; open--; leave(); });
    });
  };
  void (^out)(NSString *) = ^(NSString *s) { if (!writeLine(STDOUT_FILENO, [s dataUsingEncoding:NSUTF8StringEncoding])) exit(0); };
  JSValue *info = [js[@"JSON"] invokeMethod:@"parse" withArguments:@[ tools ?: @"{}" ]];
  JSValue *take = [js[@"millflyServer"] callWithArguments:@[ info, [NSBundle mainBundle].infoDictionary[@"CFBundleShortVersionString"] ?: @"", ask, out ]];
  if (!code || !tools || !take || take.isUndefined) { fprintf(stderr, "Millfly: files are missing from the app\n"); return 1; }
  signal(SIGPIPE, SIG_IGN);
  dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
    char *line = NULL;
    size_t room = 0;
    ssize_t n;
    while ((n = getline(&line, &room, stdin)) > 0) {
      NSString *s = [[NSString alloc] initWithBytes:line length:(NSUInteger)n encoding:NSUTF8StringEncoding] ?: @"?";
      dispatch_async(dispatch_get_main_queue(), ^{ [take callWithArguments:@[ s ]]; });
    }
    dispatch_async(dispatch_get_main_queue(), ^{ ended = YES; leave(); });
  });
  dispatch_main();
}

// ---------- app ----------
@interface App : NSObject <NSApplicationDelegate, NSWindowDelegate, WKScriptMessageHandler, WKUIDelegate, WKNavigationDelegate, UNUserNotificationCenterDelegate>
@end
@implementation App {
  NSWindow *_win;
  WKWebView *_web;
  NSMutableDictionary<NSString *, Port *> *_ports;
  id<NSObject> _awake;
  Door *_door;
  BOOL _ready;
  NSMutableArray<NSURL *> *_pending;
}
- (void)applicationWillFinishLaunching:(NSNotification *)n { _pending = [NSMutableArray array]; _ports = [NSMutableDictionary dictionary]; }
- (void)applicationDidFinishLaunching:(NSNotification *)n {
  [self buildMenu];
  WKWebViewConfiguration *c = [WKWebViewConfiguration new];
  [c setURLSchemeHandler:[Files new] forURLScheme:@"millfly"];
  [c.userContentController addScriptMessageHandler:self name:@"millfly"];
  c.mediaTypesRequiringUserActionForPlayback = WKAudiovisualMediaTypeNone; // the chime must work unattended
  UNUserNotificationCenter.currentNotificationCenter.delegate = self;
  if (getenv("MILLFLY_DEBUG")) [c.preferences setValue:@YES forKey:@"developerExtrasEnabled"];
  _web = [[WKWebView alloc] initWithFrame:NSMakeRect(0, 0, 1280, 800) configuration:c];
  _web.UIDelegate = self;
  _web.navigationDelegate = self;
  _win = [[NSWindow alloc] initWithContentRect:NSMakeRect(0, 0, 1280, 780) styleMask:NSWindowStyleMaskTitled | NSWindowStyleMaskClosable | NSWindowStyleMaskMiniaturizable | NSWindowStyleMaskResizable | NSWindowStyleMaskFullSizeContentView backing:NSBackingStoreBuffered defer:NO];
  _win.title = @"Millfly";
  _win.titlebarAppearsTransparent = YES;
  _win.titleVisibility = NSWindowTitleHidden;
  NSToolbar *tb = [[NSToolbar alloc] initWithIdentifier:@"m"]; // an empty toolbar centres the window buttons in our 50 pt header
  tb.showsBaselineSeparator = NO;
  _win.toolbar = tb;
  _win.toolbarStyle = NSWindowToolbarStyleUnified;
  _win.minSize = NSMakeSize(860, 560);
  _win.releasedWhenClosed = NO;
  _win.delegate = self;
  _win.contentView = _web;
  _win.tabbingMode = NSWindowTabbingModeDisallowed;
  [_win center];
  [_win setFrameAutosaveName:@"main"];
  [_web loadRequest:[NSURLRequest requestWithURL:[NSURL URLWithString:@"millfly://app/index.html"]]];
  [_win makeKeyAndOrderFront:nil];
  [NSApp activateIgnoringOtherApps:YES];
}
- (BOOL)applicationShouldTerminateAfterLastWindowClosed:(NSApplication *)a { return YES; }
- (BOOL)applicationSupportsSecureRestorableState:(NSApplication *)a { return YES; }

// Closing in the middle of a job must be a decision, not an accident.
- (NSApplicationTerminateReply)applicationShouldTerminate:(NSApplication *)a {
  if (_awake) {
    NSAlert *q = [NSAlert new];
    q.messageText = @"The machine is still working";
    q.informativeText = @"Quitting now interrupts the job, and the machine stops after the moves it already has. Stop the job first to lift the bit safely.";
    [q addButtonWithTitle:@"Keep working"];
    [q addButtonWithTitle:@"Quit anyway"];
    if ([q runModal] == NSAlertFirstButtonReturn) return NSTerminateCancel;
  }
  __block BOOL done = NO;
  void (^finish)(void) = ^{ if (done) return; done = YES; [self->_door close]; for (Port *p in self->_ports.allValues) [p close]; [NSApp replyToApplicationShouldTerminate:YES]; };
  [_web callAsyncJavaScript:@"if (window.millfly && millfly.saveNow) await millfly.saveNow()" arguments:nil inFrame:nil inContentWorld:WKContentWorld.pageWorld completionHandler:^(id r, NSError *e) { finish(); }];
  dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 2 * NSEC_PER_SEC), dispatch_get_main_queue(), finish);
  return NSTerminateLater;
}
- (BOOL)windowShouldClose:(NSWindow *)w { [NSApp terminate:nil]; return NO; }

- (void)send:(NSDictionary *)m {
  NSData *d = [NSJSONSerialization dataWithJSONObject:m options:0 error:nil];
  NSString *s = [[NSString alloc] initWithData:d encoding:NSUTF8StringEncoding];
  void (^go)(void) = ^{ [self->_web evaluateJavaScript:[NSString stringWithFormat:@"window.__native&&window.__native(%@)", s] completionHandler:nil]; };
  if (NSThread.isMainThread) go(); else dispatch_async(dispatch_get_main_queue(), go);
}
- (void)reply:(NSNumber *)i result:(id)r error:(NSString *)e { [self send:e ? @{ @"id": i, @"error": e } : @{ @"id": i, @"result": r ?: [NSNull null] }]; }

- (void)userContentController:(WKUserContentController *)u didReceiveScriptMessage:(WKScriptMessage *)msg {
  if (![msg.frameInfo.securityOrigin.protocol isEqualToString:@"millfly"] || ![msg.body isKindOfClass:NSDictionary.class]) return;
  NSDictionary *m = msg.body;
  NSNumber *i = m[@"id"];
  NSString *cmd = m[@"cmd"], *path = m[@"path"];
  if ([cmd isEqualToString:@"list"]) [self reply:i result:listPorts() error:nil];
  else if ([cmd isEqualToString:@"open"]) {
    if (![path hasPrefix:@"/dev/cu."] && !getenv("MILLFLY_TEST")) { [self reply:i result:nil error:@"This is not a serial port."]; return; }
    [_ports[path] close];
    Port *p = [Port new];
    __weak App *me = self;
    p.onData = ^(NSData *d) { [me send:@{ @"event": @"data", @"path": path, @"data": [d base64EncodedStringWithOptions:0] }]; };
    p.onClose = ^{ dispatch_async(dispatch_get_main_queue(), ^{ App *a = me; if (a) [a->_ports removeObjectForKey:path]; }); [me send:@{ @"event": @"closed", @"path": path }]; };
    NSString *e = [p open:path baud:[m[@"baud"] intValue] ?: 115200];
    if (!e) _ports[path] = p;
    [self reply:i result:@YES error:e];
  } else if ([cmd isEqualToString:@"write"]) {
    [_ports[path] write:[[NSData alloc] initWithBase64EncodedString:m[@"data"] options:0]];
    [self reply:i result:@YES error:nil];
  } else if ([cmd isEqualToString:@"close"]) { [_ports[path] close]; [_ports removeObjectForKey:path]; [self reply:i result:@YES error:nil]; }
  else if ([cmd isEqualToString:@"awake"]) { // no sleep and no timer throttling during a job
    BOOL on = [m[@"on"] boolValue];
    if (on && !_awake) _awake = [NSProcessInfo.processInfo beginActivityWithOptions:NSActivityUserInitiated | NSActivityIdleDisplaySleepDisabled | NSActivityLatencyCritical reason:@"Cutting"];
    if (!on && _awake) { [NSProcessInfo.processInfo endActivity:_awake]; _awake = nil; }
    [self reply:i result:@YES error:nil];
  } else if ([cmd isEqualToString:@"assistant"]) {
    if (!_door) {
      _door = [Door new];
      __weak App *me = self;
      _door.onCall = ^(NSDictionary *call, void (^done)(NSString *)) { [me assist:call done:done]; };
    }
    NSString *e = nil, *exe = [NSBundle mainBundle].executablePath;
    if ([m[@"on"] boolValue]) e = [_door open]; else [_door close];
    [self reply:i result:@{ @"command": exe, @"args": @[ @"--mcp" ], @"env": @{}, @"moved": @([exe containsString:@"/AppTranslocation/"]) } error:e];
  } else if ([cmd isEqualToString:@"allowNotify"]) {
    [UNUserNotificationCenter.currentNotificationCenter requestAuthorizationWithOptions:UNAuthorizationOptionAlert completionHandler:^(BOOL ok, NSError *e) { [self reply:i result:@(ok) error:e.localizedDescription]; }];
  } else if ([cmd isEqualToString:@"notify"]) { // the Dock icon bounces until the app is opened, even if notifications are off
    if (!NSApp.active) [NSApp requestUserAttention:NSCriticalRequest];
    UNMutableNotificationContent *n = [UNMutableNotificationContent new];
    n.title = m[@"title"]; n.body = m[@"body"];
    [UNUserNotificationCenter.currentNotificationCenter addNotificationRequest:[UNNotificationRequest requestWithIdentifier:@"millfly" content:n trigger:nil] withCompletionHandler:^(NSError *e) { [self reply:i result:@(e == nil) error:nil]; }];
  } else if ([cmd isEqualToString:@"save"]) {
    NSSavePanel *s = [NSSavePanel savePanel];
    s.nameFieldStringValue = m[@"name"];
    s.canCreateDirectories = YES;
    s.extensionHidden = NO;
    [s beginSheetModalForWindow:_win completionHandler:^(NSModalResponse r) {
      if (r != NSModalResponseOK) { [self reply:i result:nil error:nil]; return; }
      NSError *e = nil;
      if (m[@"bytes"]) [[[NSData alloc] initWithBase64EncodedString:m[@"bytes"] options:0] writeToURL:s.URL options:NSDataWritingAtomic error:&e]; // pictures
      else [(NSString *)m[@"text"] writeToURL:s.URL atomically:YES encoding:NSUTF8StringEncoding error:&e];
      [self reply:i result:s.URL.path error:e ? [@"The file could not be saved. " stringByAppendingString:e.localizedDescription] : nil];
    }];
  } else if ([cmd isEqualToString:@"ready"]) { _ready = YES; [self reply:i result:@YES error:nil]; for (NSURL *f in _pending) [self openFile:f]; [_pending removeAllObjects]; [self runTest]; }
  else [self reply:i result:nil error:@"Unknown request"];
}

/// A tool call from an AI app. The page decides what is allowed; the window may be hidden meanwhile, so no App Nap.
- (void)assist:(NSDictionary *)call done:(void (^)(NSString *))done {
  id<NSObject> busy = [NSProcessInfo.processInfo beginActivityWithOptions:NSActivityUserInitiatedAllowingIdleSystemSleep reason:@"Working for an AI app"];
  [_web callAsyncJavaScript:@"return window.millfly && millfly.assistant ? await millfly.assistant(name, args) : null" arguments:@{ @"name": call[@"name"], @"args": call[@"args"] } inFrame:nil inContentWorld:WKContentWorld.pageWorld completionHandler:^(id r, NSError *e) {
    [NSProcessInfo.processInfo endActivity:busy];
    done([r isKindOfClass:NSString.class] ? r : @"{\"error\":true,\"text\":\"Millfly could not do this. Try again in a moment.\"}");
  }];
}

/// Development only: MILLFLY_TEST=script.js runs it in the page, prints the result, saves a picture and quits.
- (void)runTest {
  const char *t = getenv("MILLFLY_TEST");
  if (!t) return;
  NSString *file = @(t), *js = [NSString stringWithContentsOfFile:file encoding:NSUTF8StringEncoding error:nil];
  [_web callAsyncJavaScript:js ?: @"" arguments:nil inFrame:nil inContentWorld:WKContentWorld.pageWorld completionHandler:^(id r, NSError *e) {
    printf("%s\n", [[(e ? e.userInfo : r) description] UTF8String]); fflush(stdout);
    [self->_web takeSnapshotWithConfiguration:nil completionHandler:^(NSImage *img, NSError *e2) {
      if (img) [[[NSBitmapImageRep imageRepWithData:img.TIFFRepresentation] representationUsingType:NSBitmapImageFileTypePNG properties:@{}] writeToFile:[file stringByAppendingString:@".png"] atomically:YES];
      exit(0);
    }];
  }];
}

- (void)userNotificationCenter:(UNUserNotificationCenter *)c didReceiveNotificationResponse:(UNNotificationResponse *)r withCompletionHandler:(void (^)(void))done {
  dispatch_async(dispatch_get_main_queue(), ^{ [NSApp activateIgnoringOtherApps:YES]; [self->_win makeKeyAndOrderFront:nil]; done(); });
}

// ---------- files ----------
- (void)application:(NSApplication *)a openURLs:(NSArray<NSURL *> *)urls { for (NSURL *u in urls) { if (_ready) [self openFile:u]; else [_pending addObject:u]; } }
- (void)openFile:(NSURL *)u { NSData *d = [NSData dataWithContentsOfURL:u]; if (d) [self send:@{ @"event": @"file", @"name": u.lastPathComponent, @"data": [d base64EncodedStringWithOptions:0] }]; }
- (void)webView:(WKWebView *)v runOpenPanelWithParameters:(WKOpenPanelParameters *)p initiatedByFrame:(WKFrameInfo *)f completionHandler:(void (^)(NSArray<NSURL *> *))done {
  NSOpenPanel *o = [NSOpenPanel openPanel];
  o.allowsMultipleSelection = p.allowsMultipleSelection;
  o.canChooseDirectories = NO;
  [o beginSheetModalForWindow:_win completionHandler:^(NSModalResponse r) { done(r == NSModalResponseOK ? o.URLs : nil); }];
}
- (void)webView:(WKWebView *)v decidePolicyForNavigationAction:(WKNavigationAction *)a decisionHandler:(void (^)(WKNavigationActionPolicy))done {
  NSURL *u = a.request.URL;
  if ([u.scheme isEqualToString:@"millfly"] || [u.scheme isEqualToString:@"about"]) { done(WKNavigationActionPolicyAllow); return; }
  if ([u.scheme isEqualToString:@"https"]) [NSWorkspace.sharedWorkspace openURL:u];
  done(WKNavigationActionPolicyCancel);
}
- (void)webViewWebContentProcessDidTerminate:(WKWebView *)v { // stop motion before starting again
  for (Port *p in _ports.allValues) { [p write:[@"!" dataUsingEncoding:NSASCIIStringEncoding]]; [p close]; }
  [_ports removeAllObjects];
  _ready = NO;
  [v reload];
}

// ---------- menu ----------
- (void)command:(NSMenuItem *)i { [self send:@{ @"event": @"menu", @"name": i.representedObject }]; }
- (void)buildMenu {
  NSMenu *bar = [NSMenu new];
  NSMenu * (^sub)(NSString *) = ^(NSString *t) { NSMenuItem *i = [NSMenuItem new]; NSMenu *m = [[NSMenu alloc] initWithTitle:t]; i.submenu = m; [bar addItem:i]; return m; };
  void (^web)(NSMenu *, NSString *, NSString *, NSString *) = ^(NSMenu *m, NSString *t, NSString *k, NSString *n) { NSMenuItem *i = [m addItemWithTitle:t action:@selector(command:) keyEquivalent:k]; i.target = self; i.representedObject = n; };
  NSMenu *m = sub(@"Millfly");
  [m addItemWithTitle:@"About Millfly" action:@selector(orderFrontStandardAboutPanel:) keyEquivalent:@""];
  [m addItem:NSMenuItem.separatorItem];
  [m addItemWithTitle:@"Hide Millfly" action:@selector(hide:) keyEquivalent:@"h"];
  [m addItemWithTitle:@"Quit Millfly" action:@selector(terminate:) keyEquivalent:@"q"];
  m = sub(@"File");
  web(m, @"New Project…", @"n", @"new"); web(m, @"Open…", @"o", @"open"); web(m, @"Import…", @"i", @"import");
  [m addItem:NSMenuItem.separatorItem];
  web(m, @"Save…", @"s", @"save"); web(m, @"Export G-code…", @"e", @"export");
  m = sub(@"Edit"); // Undo stays with the page: it knows whether a text field or the drawing has focus
  [m addItemWithTitle:@"Cut" action:@selector(cut:) keyEquivalent:@"x"];
  [m addItemWithTitle:@"Copy" action:@selector(copy:) keyEquivalent:@"c"];
  [m addItemWithTitle:@"Paste" action:@selector(paste:) keyEquivalent:@"v"];
  [m addItemWithTitle:@"Select All" action:@selector(selectAll:) keyEquivalent:@"a"];
  m = sub(@"Window");
  [m addItemWithTitle:@"Minimize" action:@selector(performMiniaturize:) keyEquivalent:@"m"];
  [m addItemWithTitle:@"Zoom" action:@selector(performZoom:) keyEquivalent:@""];
  [m addItemWithTitle:@"Enter Full Screen" action:@selector(toggleFullScreen:) keyEquivalent:@"f"].keyEquivalentModifierMask = NSEventModifierFlagCommand | NSEventModifierFlagControl;
  NSApp.windowsMenu = m;
  NSApp.mainMenu = bar;
}
@end

int main(int argc, char **argv) {
  @autoreleasepool {
    if (argc > 1 && !strcmp(argv[1], "--mcp")) return serveMCP();
    NSApplication *a = NSApplication.sharedApplication;
    static App *d;
    d = [App new];
    a.delegate = d;
    [a setActivationPolicy:NSApplicationActivationPolicyRegular];
    [a run];
  }
  return 0;
}
