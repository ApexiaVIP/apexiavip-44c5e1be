import SwiftUI

private let champagne = Color(red: 0.78, green: 0.69, blue: 0.52)

/// The whole watch app: the next car, and how to reach the driver.
///
/// There is no list and no booking form. A member looking at their wrist
/// wants to know what time the car comes, where it is taking them, and which
/// car to get into. Anything else belongs on the phone, where there is room
/// for it.
struct NextJourneyView: View {
    @EnvironmentObject private var link: WatchLink

    var body: some View {
        ScrollView {
            if let journey = link.journey {
                booked(journey)
            } else if link.hasHeardFromPhone {
                message("No journey booked", detail: "Book on your phone and it will appear here.")
            } else {
                message("Open Apexia VIP on your phone", detail: "Your next journey arrives once the phone has sent it.")
            }
        }
        .navigationTitle("Apexia VIP")
    }

    private func booked(_ j: Journey) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(j.whenLabel)
                .font(.title3.weight(.semibold))
                .foregroundStyle(champagne)

            leg(icon: "circle", text: j.pickup)
            leg(icon: "mappin", text: j.dropoff)

            if j.isAllocated {
                Divider()
                VStack(alignment: .leading, spacing: 2) {
                    Text(j.chauffeur).font(.footnote.weight(.medium))
                    if !j.vehicle.isEmpty {
                        Text(j.registration.isEmpty ? j.vehicle : "\(j.vehicle) · \(j.registration)")
                            .font(.caption2)
                            .foregroundStyle(.secondary)
                    }
                }
                if !j.chauffeurPhone.isEmpty,
                   let dial = URL(string: "tel://\(j.chauffeurPhone)") {
                    Link(destination: dial) {
                        Label("Call chauffeur", systemImage: "phone.fill")
                            .font(.footnote)
                    }
                    .tint(champagne)
                }
            } else {
                // Said plainly, because the gap between booking and allocation
                // is the window where a member is most likely to check and
                // most likely to read a blank space as something gone wrong.
                Text("Chauffeur allocated nearer the time")
                    .font(.caption2)
                    .foregroundStyle(.secondary)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, 2)
    }

    private func leg(icon: String, text: String) -> some View {
        Label {
            Text(text).font(.caption).fixedSize(horizontal: false, vertical: true)
        } icon: {
            Image(systemName: icon).font(.caption2).foregroundStyle(champagne)
        }
    }

    private func message(_ title: String, detail: String) -> some View {
        VStack(spacing: 6) {
            Text(title).font(.footnote.weight(.medium)).multilineTextAlignment(.center)
            Text(detail).font(.caption2).foregroundStyle(.secondary).multilineTextAlignment(.center)
        }
        .frame(maxWidth: .infinity)
        .padding(.top, 20)
    }
}
