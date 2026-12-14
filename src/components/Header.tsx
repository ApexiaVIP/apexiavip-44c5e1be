import { Link } from "react-router-dom";
import apexiaLogo from "@/assets/apexia-logo.svg";
import { useAuth } from "@/hooks/useAuth";
import { isInstalledApp } from "@/lib/appLinks";

interface Props {
  /**
   * Get out of the way.
   *
   * A chauffeur with a job in hand is looking at one thing, often at arm's
   * length in a dark car, and the badge and the menu are not it. The header
   * stays, because signing off has to be reachable, but it gives the screen
   * back to the job.
   */
  compact?: boolean;
}

const Header = ({ compact = false }: Props) => {
  const { user, isAdmin, profile, signOut } = useAuth();
  const native = isInstalledApp();
  return (
    <header className="app-header fixed top-0 left-0 right-0 z-50 bg-background/80 backdrop-blur-md pt-[env(safe-area-inset-top)]">
      <div className={`container mx-auto px-8 ${compact ? "py-2" : "py-6"}`}>
        <nav className="flex items-center justify-between">
          <Link to="/" className="flex items-center space-x-3">
            <img
              src={apexiaLogo}
              alt="Apexia VIP"
              className={compact ? "h-7 w-auto" : "h-14 md:h-16 w-auto"}
              width="944"
              height="550"
            />
          </Link>
          
          <div className="flex items-center space-x-6 md:space-x-12">
            {!native && (
              <>
                <a
                  href="/#services"
                  className="hidden md:inline text-smoke hover:text-foreground transition-colors duration-500 text-xs tracking-[0.2em] uppercase"
                >
                  Services
                </a>
                <a
                  href="/#contact"
                  className="hidden md:inline text-smoke hover:text-foreground transition-colors duration-500 text-xs tracking-[0.2em] uppercase"
                >
                  Contact
                </a>
                <Link
                  to="/app"
                  className="text-smoke hover:text-foreground transition-colors duration-500 text-xs tracking-[0.2em] uppercase"
                >
                  App
                </Link>
                {!user && (
                  <Link
                    to="/apply"
                    className="hidden md:inline text-smoke hover:text-foreground transition-colors duration-500 text-xs tracking-[0.2em] uppercase"
                  >
                    Apply
                  </Link>
                )}
              </>
            )}
            {(profile as { is_driver?: boolean } | null)?.is_driver === true && !native && (
              <Link
                to="/driver"
                className="text-smoke hover:text-foreground transition-colors duration-500 text-xs tracking-[0.2em] uppercase"
              >
                Driving
              </Link>
            )}
            {isAdmin && !native && (
              <Link
                to="/admin"
                className="text-smoke hover:text-foreground transition-colors duration-500 text-xs tracking-[0.2em] uppercase"
              >
                Admin
              </Link>
            )}
            {/* A desk user reaches their day sheet from here too, or the
                route exists with nothing pointing at it */}
            {user && !native && (profile as { corporate?: string } | null)?.corporate && (
              <Link
                to="/journeys"
                className="text-smoke hover:text-foreground transition-colors duration-500 text-xs tracking-[0.2em] uppercase"
              >
                Journeys
              </Link>
            )}
            {user && !native && (
              <Link
                to="/bookings"
                className="text-smoke hover:text-foreground transition-colors duration-500 text-xs tracking-[0.2em] uppercase"
              >
                Bookings
              </Link>
            )}
            {user && !native && (
              <Link
                to="/profile"
                className="text-smoke hover:text-foreground transition-colors duration-500 text-xs tracking-[0.2em] uppercase"
              >
                Account
              </Link>
            )}
            {user ? (
              <button
                type="button"
                onClick={() => signOut()}
                className="text-smoke hover:text-foreground transition-colors duration-500 text-xs tracking-[0.2em] uppercase"
              >
                Sign Out
              </button>
            ) : (
              <Link
                to="/login"
                className="text-champagne hover:text-foreground transition-colors duration-500 text-xs tracking-[0.2em] uppercase"
              >
                Members
              </Link>
            )}
          </div>
        </nav>
      </div>
    </header>
  );
};

export default Header;
