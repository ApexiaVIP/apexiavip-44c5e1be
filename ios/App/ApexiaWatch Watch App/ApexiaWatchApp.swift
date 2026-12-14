import SwiftUI

@main
struct ApexiaWatchApp: App {
    @StateObject private var link = WatchLink()

    var body: some Scene {
        WindowGroup {
            NextJourneyView()
                .environmentObject(link)
        }
    }
}
