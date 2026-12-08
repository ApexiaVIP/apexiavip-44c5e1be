/**
 * The places this firm goes to again and again.
 *
 * A member adding an airport typed the terminal out and hoped the search
 * understood it. These are the same journeys written down once, so the member
 * picks the name and the address is looked up for them.
 *
 * Nothing here is an address. Each entry is a name a member recognises and the
 * words to look it up by, because an address typed out here is an address that
 * goes stale and sends a car to the wrong gate. The lookup is the same one
 * every other address in the app comes through.
 */
export interface NamedPlace {
  /** What the member sees, and what the address is saved as unless renamed */
  name: string;
  /** What the place search is asked for */
  query: string;
}

export interface PlaceGroup {
  label: string;
  places: NamedPlace[];
}

const at = (name: string, query?: string): NamedPlace => ({ name, query: query ?? name });

/*
 * Terminals are listed separately on purpose. "Manchester Airport" drops a
 * passenger at whichever door the lookup picks first, and the walk between
 * terminal one and terminal two with luggage is the complaint that follows.
 */
const AIRPORTS: NamedPlace[] = [
  at("Manchester Airport, Terminal 1", "Manchester Airport Terminal 1 departures"),
  at("Manchester Airport, Terminal 2", "Manchester Airport Terminal 2 departures"),
  at("Manchester Airport, Terminal 3", "Manchester Airport Terminal 3 departures"),
  at("Manchester, The Jet Centre", "Manchester Airport Jet Centre private aviation"),
  at("Liverpool John Lennon Airport"),
  at("Leeds Bradford Airport"),
  at("Birmingham Airport"),
  at("East Midlands Airport"),
  at("Heathrow, Terminal 2", "Heathrow Airport Terminal 2 departures"),
  at("Heathrow, Terminal 3", "Heathrow Airport Terminal 3 departures"),
  at("Heathrow, Terminal 4", "Heathrow Airport Terminal 4 departures"),
  at("Heathrow, Terminal 5", "Heathrow Airport Terminal 5 departures"),
  at("Gatwick, North Terminal", "Gatwick Airport North Terminal departures"),
  at("Gatwick, South Terminal", "Gatwick Airport South Terminal departures"),
  at("London City Airport"),
  at("Luton Airport"),
  at("Stansted Airport"),
  at("Farnborough Airport"),
];

/*
 * The grounds and training bases. The City Football Academy is the work
 * address of a good proportion of the people this firm carries, which is why
 * it is here rather than left to a search.
 */
const GROUNDS: NamedPlace[] = [
  at("City Football Academy", "City Football Academy Etihad Campus Manchester"),
  at("Etihad Stadium", "Etihad Stadium Manchester"),
  at("Co-op Live", "Co-op Live Manchester"),
  at("Carrington Training Ground", "Carrington Training Ground Manchester"),
  at("Old Trafford", "Old Trafford Manchester United"),
];

/*
 * A starter list, not the firm's own. These are the Manchester and Cheshire
 * hotels an account of this kind tends to use; whichever ones the office
 * actually books should be kept and the rest taken out, because a list nobody
 * recognises is worse than no list.
 */
const HOTELS: NamedPlace[] = [
  at("The Lowry Hotel", "The Lowry Hotel Salford Manchester"),
  at("The Midland", "The Midland Hotel Manchester"),
  at("Stock Exchange Hotel", "Stock Exchange Hotel Manchester"),
  at("King Street Townhouse", "King Street Townhouse Manchester"),
  at("Dakota Manchester", "Dakota Hotel Manchester"),
  at("Hotel Football", "Hotel Football Old Trafford"),
  at("The Mere Golf Resort", "The Mere Golf Resort and Spa Knutsford"),
  at("Alderley Edge Hotel", "Alderley Edge Hotel Cheshire"),
];

export const PLACE_GROUPS: PlaceGroup[] = [
  { label: "Airports", places: AIRPORTS },
  { label: "Grounds and training", places: GROUNDS },
  { label: "Hotels", places: HOTELS },
];

/** Every named place, flat, for looking one up by the name picked */
export const namedPlaces = (): NamedPlace[] => PLACE_GROUPS.flatMap((g) => g.places);

export const findNamedPlace = (name: string): NamedPlace | null =>
  namedPlaces().find((p) => p.name === name) ?? null;
