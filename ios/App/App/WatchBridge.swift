import Foundation
import Capacitor
import WatchConnectivity

/// Hands the member's next journey to the watch.
///
/// The web app already loads the bookings list to draw it; this takes the
/// first one still to come and pushes it across. `updateApplicationContext`
/// replaces whatever was there before, which is what we want: there is one
/// next journey and a stale copy is worse than none.
///
/// Sending nothing is meaningful, so the watch is told about that too. A
/// member who cancels their only booking should see an empty watch, not
/// yesterday's car.
@objc(WatchBridge)
public class WatchBridge: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "WatchBridge"
    public let jsName = "WatchBridge"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "setNextJourney", returnType: CAPPluginReturnPromise),
    ]

    private var session: WCSession? {
        guard WCSession.isSupported() else { return nil }
        let s = WCSession.default
        if s.activationState == .notActivated {
            s.delegate = WatchBridgeDelegate.shared
            s.activate()
        }
        return s
    }

    @objc func setNextJourney(_ call: CAPPluginCall) {
        guard let session else {
            // No paired watch support on this device. Not an error: most
            // members do not have one, and the web app should not care.
            call.resolve(["sent": false])
            return
        }

        var context: [String: Any] = [:]
        if let journey = call.getObject("journey"),
           let data = try? JSONSerialization.data(withJSONObject: journey) {
            context["journey"] = data
        }

        do {
            try session.updateApplicationContext(context)
            call.resolve(["sent": true])
        } catch {
            // A failure here means the watch is a little out of date, which
            // is not worth troubling the member about.
            call.resolve(["sent": false])
        }
    }
}

/// WCSession insists on a delegate even where, as here, nothing is expected
/// back from the watch.
final class WatchBridgeDelegate: NSObject, WCSessionDelegate {
    static let shared = WatchBridgeDelegate()

    func session(_ session: WCSession, activationDidCompleteWith state: WCSessionActivationState, error: Error?) {}
    func sessionDidBecomeInactive(_ session: WCSession) {}
    func sessionDidDeactivate(_ session: WCSession) {
        // Re-activate so a swap to a different watch keeps working.
        session.activate()
    }
}
