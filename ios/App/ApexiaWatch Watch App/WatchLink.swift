import Foundation
import WatchConnectivity

/// Receives the next journey from the phone and keeps the last one it was
/// given.
///
/// The phone sends it with `updateApplicationContext`, which keeps only the
/// most recent payload and delivers it whether or not the watch app is
/// running. That is exactly the shape of this problem: there is only ever one
/// next journey, an older copy is worthless, and the watch needs it to be
/// there already when the wrist comes up rather than after a round trip.
///
/// The last payload is also kept on disk, so that raising the wrist out of
/// range of the phone still shows the journey rather than an empty screen.
/// It is a time, two addresses and a car; nothing a lock screen should hide.
@MainActor
final class WatchLink: NSObject, ObservableObject {
    @Published private(set) var journey: Journey?
    @Published private(set) var hasHeardFromPhone = false

    private let store = URL.documentsDirectory.appending(path: "next-journey.json")

    override init() {
        super.init()
        journey = readFromDisk()
        hasHeardFromPhone = journey != nil
        guard WCSession.isSupported() else { return }
        WCSession.default.delegate = self
        WCSession.default.activate()
    }

    fileprivate func apply(_ context: [String: Any]) {
        // An empty payload is the phone saying there is nothing booked, which
        // is different from never having heard from it. Both clear the stored
        // copy, so the watch cannot show a journey that has been cancelled.
        guard let raw = context["journey"] as? Data else {
            write(nil)
            return
        }
        write(try? JSONDecoder().decode(Journey.self, from: raw))
    }

    private func write(_ next: Journey?) {
        journey = next
        hasHeardFromPhone = true
        if let next, let data = try? JSONEncoder().encode(next) {
            try? data.write(to: store, options: .atomic)
        } else {
            try? FileManager.default.removeItem(at: store)
        }
    }

    private func readFromDisk() -> Journey? {
        guard let data = try? Data(contentsOf: store) else { return nil }
        return try? JSONDecoder().decode(Journey.self, from: data)
    }
}

extension WatchLink: WCSessionDelegate {
    nonisolated func session(
        _ session: WCSession,
        activationDidCompleteWith state: WCSessionActivationState,
        error: Error?
    ) {
        // Whatever the phone last sent is waiting here on activation, so read
        // it rather than sitting empty until the phone next changes something.
        let context = session.receivedApplicationContext
        guard !context.isEmpty else { return }
        Task { @MainActor in self.apply(context) }
    }

    nonisolated func session(
        _ session: WCSession,
        didReceiveApplicationContext context: [String: Any]
    ) {
        Task { @MainActor in self.apply(context) }
    }
}
