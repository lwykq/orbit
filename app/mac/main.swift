// The window on a Mac. It starts the small server (server.mjs) and shows its page, nothing else.
import Cocoa
import WebKit

let title = "Orbit"
let isDemo = CommandLine.arguments.contains("--demo")

/// "--trash <files>" moves files to the Trash, where they can be brought back. The server asks for that.
if let place = CommandLine.arguments.firstIndex(of: "--trash") {
    do {
        for file in CommandLine.arguments[(place + 1)...] { try FileManager.default.trashItem(at: URL(fileURLWithPath: file), resultingItemURL: nil) }
        exit(0)
    } catch {
        FileHandle.standardError.write(Data(error.localizedDescription.utf8))
        exit(1)
    }
}

func dataFolder() -> URL {
    if let other = ProcessInfo.processInfo.environment["ORBIT_DATA"], !other.isEmpty { return URL(fileURLWithPath: other) }
    let own = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("lwykq/\(title)")
    return isDemo ? own.appendingPathComponent("demo") : own
}

struct Trouble: LocalizedError {
    let errorDescription: String?
    init(_ words: String) { errorDescription = words }
}

final class Orbit: NSObject, NSApplicationDelegate, NSWindowDelegate, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate, WKScriptMessageHandlerWithReply {
    let data = dataFolder()
    var window: NSWindow!
    var view: WKWebView!
    var server: Process?
    var home: URL?
    var restarts = 0
    var isClosing = false

    func applicationDidFinishLaunching(_ note: Notification) {
        makeMenu()
        makeWindow()
        do { try FileManager.default.createDirectory(at: data, withIntermediateDirectories: true) } catch { return giveUp(error) }
        open()
        NSApp.activate(ignoringOtherApps: true)
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ app: NSApplication) -> Bool { true }
    func applicationWillTerminate(_ note: Notification) { isClosing = true }
    func applicationSupportsSecureRestorableState(_ app: NSApplication) -> Bool { true }

    // ---------------------------------------------------------------- the window

    func makeWindow() {
        let settings = WKWebViewConfiguration()
        settings.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "orbit")
        settings.preferences.isElementFullscreenEnabled = true
        settings.mediaTypesRequiringUserActionForPlayback = []  // the page has its own button for the sound, and it starts off
        view = WKWebView(frame: .zero, configuration: settings)
        view.navigationDelegate = self
        view.uiDelegate = self
        view.underPageBackgroundColor = .black
        view.setValue(false, forKey: "drawsBackground")

        let all = NSScreen.main?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)
        window = NSWindow(contentRect: all, styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
        window.title = title
        window.delegate = self
        window.minSize = NSSize(width: 560, height: 420)
        window.backgroundColor = .black
        window.appearance = NSAppearance(named: .darkAqua)
        window.titlebarAppearsTransparent = true
        window.isReleasedWhenClosed = false
        window.contentView = view
        window.setFrame(all, display: false)
        window.setFrameUsingName(title)
        window.setFrameAutosaveName(title)
        window.makeKeyAndOrderFront(nil)
        window.makeFirstResponder(view)
        fitText()
    }

    func windowDidResize(_ note: Notification) { fitText() }

    /// Bigger letters on a big window, so they are readable from where you sit.
    func fitText() {
        let zoom = (max(1, min(1.4, window.frame.width / 1950)) * 100).rounded() / 100
        if abs(view.pageZoom - zoom) > 0.01 { view.pageZoom = zoom }
    }

    /// Without this menu, copy and paste would not work.
    func makeMenu() {
        let bar = NSMenu()
        func add(_ name: String, _ items: [NSMenuItem]) {
            let menu = NSMenu(title: name)
            items.forEach(menu.addItem)
            let holder = NSMenuItem()
            holder.submenu = menu
            bar.addItem(holder)
        }
        func item(_ name: String, _ act: Selector, _ key: String, _ also: NSEvent.ModifierFlags = .command) -> NSMenuItem {
            let one = NSMenuItem(title: name, action: act, keyEquivalent: key)
            one.keyEquivalentModifierMask = also
            return one
        }
        add(title, [
            item("About \(title)", #selector(NSApplication.orderFrontStandardAboutPanel(_:)), ""), .separator(),
            item("Hide \(title)", #selector(NSApplication.hide(_:)), "h"),
            item("Hide Others", #selector(NSApplication.hideOtherApplications(_:)), "h", [.command, .option]), .separator(),
            item("Quit \(title)", #selector(NSApplication.terminate(_:)), "q"),
        ])
        add("Edit", [
            item("Undo", Selector(("undo:")), "z"), item("Redo", Selector(("redo:")), "z", [.command, .shift]), .separator(),
            item("Cut", #selector(NSText.cut(_:)), "x"), item("Copy", #selector(NSText.copy(_:)), "c"),
            item("Paste", #selector(NSText.paste(_:)), "v"), item("Select All", #selector(NSText.selectAll(_:)), "a"),
        ])
        add("Window", [
            item("Minimize", #selector(NSWindow.performMiniaturize(_:)), "m"), item("Close", #selector(NSWindow.performClose(_:)), "w"),
            item("Full Screen", #selector(NSWindow.toggleFullScreen(_:)), "f", [.command, .control]),
        ])
        NSApp.mainMenu = bar
    }

    // ---------------------------------------------------------------- the server

    func open() {
        startServer { [weak self] result in
            guard let self, !self.isClosing else { return }
            switch result {
            case .success(let address):
                self.home = address
                self.view.load(URLRequest(url: address))
            case .failure(let error): self.giveUp(error)
            }
        }
    }

    func giveUp(_ error: Error) {
        if isClosing { return }
        let box = NSAlert()
        box.alertStyle = .warning
        box.messageText = "It did not start."
        box.informativeText = error.localizedDescription
        box.runModal()
        NSApp.terminate(nil)
    }

    /// Starts server.mjs and waits for the address it says. The key in it is new every time.
    func startServer(_ done: @escaping (Result<URL, Error>) -> Void) {
        let parts = Bundle.main.resourceURL!.appendingPathComponent("app")
        let process = Process()
        process.executableURL = parts.appendingPathComponent("node")
        process.arguments = [parts.appendingPathComponent("server.mjs").path, "--tell"] + (isDemo ? ["--demo"] : [])
        process.currentDirectoryURL = data
        process.environment = ProcessInfo.processInfo.environment.merging(["ORBIT_DATA": data.path, "ORBIT_WINDOW": Bundle.main.executablePath!]) { $1 }
        let out = Pipe(), wrong = Pipe()
        process.standardOutput = out
        process.standardError = wrong
        var said = Data(), trouble = Data(), isOver = false
        // Everything below runs on the main thread, one after the other.
        let finish: (Result<URL, Error>) -> Void = { result in
            if isOver { return }
            isOver = true
            done(result)
        }
        let sayWrong = { (instead: String) in
            finish(.failure(Trouble(trouble.isEmpty ? instead : String(decoding: trouble.prefix(4000), as: UTF8.self))))
        }
        out.fileHandleForReading.readabilityHandler = { handle in
            let more = handle.availableData
            if more.isEmpty { handle.readabilityHandler = nil }
            DispatchQueue.main.async {
                said.append(more)
                let words = String(decoding: said, as: UTF8.self)
                guard words.contains("\n"), let line = words.split(separator: "\n").first, let address = URL(string: String(line)), address.host == "127.0.0.1" else { return }
                finish(.success(address))
            }
        }
        wrong.fileHandleForReading.readabilityHandler = { handle in
            let more = handle.availableData
            if more.isEmpty { handle.readabilityHandler = nil }
            DispatchQueue.main.async { if trouble.count < 4000 { trouble.append(more) } }
        }
        process.terminationHandler = { [weak self] _ in
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) {
                sayWrong("The part that reads your chats closed again.")
                self?.serverGone(process)
            }
        }
        do { try process.run() } catch { return finish(.failure(error)) }
        server = process
        DispatchQueue.main.asyncAfter(deadline: .now() + 20) { sayWrong("The part that reads your chats gave no answer.") }
    }

    func serverGone(_ which: Process) {
        if isClosing || home == nil || which !== server { return }
        restarts += 1
        if restarts <= 5 { open() }
    }

    // ---------------------------------------------------------------- the page

    func isOurs(_ address: URL?) -> Bool {
        guard let address, let home else { return false }
        return address.scheme == home.scheme && address.host == home.host && address.port == home.port
    }

    func openOutside(_ address: URL?) {
        guard let address, address.scheme == "https" || address.scheme == "http" else { return }
        NSWorkspace.shared.open(address)
    }

    func webView(_ view: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
        if action.shouldPerformDownload { return .download }
        if isOurs(action.request.url) { return .allow }
        openOutside(action.request.url)
        return .cancel
    }

    func webView(_ view: WKWebView, createWebViewWith settings: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        openOutside(action.request.url)
        return nil
    }

    func webViewWebContentProcessDidTerminate(_ view: WKWebView) { view.reload() }

    /// "look" bounces the icon until you look, "folder" opens the folder window.
    func userContentController(_ all: WKUserContentController, didReceive message: WKScriptMessage) async -> (Any?, String?) {
        let from = message.frameInfo.securityOrigin
        guard message.frameInfo.isMainFrame, from.host == home?.host, from.port == home?.port else { return (nil, "No.") }
        switch message.body as? String {
        case "look":
            if !NSApp.isActive { NSApp.requestUserAttention(.informationalRequest) }
            return ("", nil)
        case "folder":
            let box = NSOpenPanel()
            box.message = "Where should Claude work?"
            box.canChooseFiles = false
            box.canChooseDirectories = true
            box.canCreateDirectories = true
            return (await box.beginSheetModal(for: window) == .OK ? box.url?.path ?? "" : "", nil)
        default: return (nil, "No.")
        }
    }

    func webView(_ view: WKWebView, runOpenPanelWith wishes: WKOpenPanelParameters, initiatedByFrame frame: WKFrameInfo) async -> [URL]? {
        let box = NSOpenPanel()
        box.allowsMultipleSelection = wishes.allowsMultipleSelection
        box.canChooseDirectories = wishes.allowsDirectories
        return await box.beginSheetModal(for: window) == .OK ? box.urls : nil
    }

    // ---------------------------------------------------------------- a saved chat goes to the downloads

    func webView(_ view: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) { download.delegate = self }

    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename name: String) async -> URL? {
        let folder = FileManager.default.urls(for: .downloadsDirectory, in: .userDomainMask)[0]
        let wish = folder.appendingPathComponent(name)
        var file = wish
        var n = 2
        while FileManager.default.fileExists(atPath: file.path) {
            file = folder.appendingPathComponent("\(wish.deletingPathExtension().lastPathComponent) \(n).\(wish.pathExtension)")
            n += 1
        }
        return file
    }
}

let app = NSApplication.shared
let orbit = Orbit()
app.delegate = orbit
app.setActivationPolicy(.regular)
app.run()
