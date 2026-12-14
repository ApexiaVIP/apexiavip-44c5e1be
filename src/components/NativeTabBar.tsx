import { NavLink, useLocation } from "react-router-dom";
import { CalendarPlus, CarFront, ClipboardList, Navigation, ShieldCheck, UserRound } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { isInstalledApp } from "@/lib/appLinks";

const memberTabs = [
  { to: "/book", label: "Book", icon: CalendarPlus },
  { to: "/bookings", label: "Bookings", icon: CarFront },
  { to: "/profile", label: "Account", icon: UserRound },
];

/**
 * Navigation for the store apps. Only appears once a member is signed in,
 * and never on the website.
 *
 * A bar across the bottom on a phone, and a labelled rail down the right on
 * anything with room beside the content: a folding phone opened out, or a
 * tablet. Which one it is, is decided in CSS rather than here, so unfolding
 * the phone reflows the page at once instead of waiting on a resize event
 * and a re-render. The markup is the same either way; index.css turns the
 * bar on its side.
 *
 * The rail is the better half of the deal for somebody with a lot of entries.
 * An admin who also drives has five, which is a squeeze along the bottom of a
 * phone and comfortable down the side of an open one, with the words in full.
 */
const NativeTabBar = () => {
  const { user, profile, mfaVerified, isAdmin } = useAuth();
  const { pathname } = useLocation();
  if (!isInstalledApp() || !user || !mfaVerified) return null;
  if (pathname === "/login" || pathname.startsWith("/mcfc")) return null;

  const isChauffeur = (profile as { is_driver?: boolean } | null)?.is_driver === true;
  // Somebody who runs a club's travel desk gets their day sheet in the app.
  // The desk itself stays on a computer; this is the reading half of it.
  const onDesk = !!(profile as { corporate?: string } | null)?.corporate;
  // A chauffeur has one screen, so the bar would only get in the way. Someone
  // who is both, which the office are while they are testing, keeps it.
  if (isChauffeur && !isAdmin) return null;

  const visible = [
    ...memberTabs,
    ...(onDesk ? [{ to: "/journeys", label: "Team", icon: ClipboardList }] : []),
    ...(isChauffeur ? [{ to: "/driver", label: "Driving", icon: Navigation }] : []),
    ...(isAdmin ? [{ to: "/admin", label: "Admin", icon: ShieldCheck }] : []),
  ];

  return (
    <nav
      aria-label="App navigation"
      className="app-nav fixed bottom-0 left-0 right-0 z-50 bg-background/90 backdrop-blur-md border-t border-border pb-[env(safe-area-inset-bottom)]"
    >
      <div className="app-nav-items flex">
        {visible.map(({ to, label, icon: Icon }) => (
          <NavLink
            key={to}
            to={to}
            className={({ isActive }) =>
              `app-nav-link flex-1 flex flex-col items-center gap-1.5 pt-3 pb-2 text-[10px] tracking-[0.2em] uppercase transition-colors duration-300 ${
                isActive ? "text-champagne" : "text-smoke"
              }`
            }
          >
            <Icon className="app-nav-icon w-5 h-5 shrink-0" strokeWidth={1.5} />
            {label}
          </NavLink>
        ))}
      </div>
    </nav>
  );
};

export default NativeTabBar;
