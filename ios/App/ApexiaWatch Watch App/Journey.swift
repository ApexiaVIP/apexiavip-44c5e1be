import Foundation

/// The one journey the watch cares about: the next one.
///
/// Deliberately a flat copy of what the phone already knows rather than
/// anything the watch fetches for itself. The watch has no sign-in of its
/// own and no membership session, and giving it one would mean a second
/// place where a member's credentials live. The phone is signed in already,
/// so the phone does the asking and hands over the answer.
struct Journey: Codable, Equatable {
    let reference: String
    let startsAt: Date
    let pickup: String
    let dropoff: String
    /// Blank until the office has allocated a car.
    let vehicle: String
    let registration: String
    let chauffeur: String
    /// Blank until allocated. Digits only, so the watch can dial it.
    let chauffeurPhone: String

    var isAllocated: Bool { !chauffeur.isEmpty }

    /// "Today 14:30", "Tomorrow 09:00", "Sat 3 Jan 18:45".
    var whenLabel: String {
        let cal = Calendar.current
        let time = Journey.timeFormat.string(from: startsAt)
        if cal.isDateInToday(startsAt) { return "Today \(time)" }
        if cal.isDateInTomorrow(startsAt) { return "Tomorrow \(time)" }
        return "\(Journey.dayFormat.string(from: startsAt)) \(time)"
    }

    private static let timeFormat: DateFormatter = {
        let f = DateFormatter()
        f.dateFormat = "HH:mm"
        return f
    }()

    private static let dayFormat: DateFormatter = {
        let f = DateFormatter()
        f.dateFormat = "EEE d MMM"
        return f
    }()
}
