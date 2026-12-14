import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route, Navigate, useLocation, useNavigate } from "react-router-dom";
import { useEffect } from "react";
import { AuthProvider } from "@/hooks/useAuth";
import { initialAuthType, initialAuthError } from "@/lib/authHash";
import Index from "./pages/Index";
import VehicleDetail from "./pages/VehicleDetail";
import Login from "./pages/Login";
import Welcome from "./pages/Welcome";
import Profile from "./pages/Profile";
import Bookings from "./pages/Bookings";
import Admin from "./pages/Admin";
import Privacy from "./pages/Privacy";
import GetApp from "./pages/GetApp";
import Apply from "./pages/Apply";
import Driver from "./pages/Driver";
import AppSidebar from "@/components/AppSidebar";
import NativeTabBar from "@/components/NativeTabBar";
import Book from "./pages/Book";
import { isInstalledApp } from "@/lib/appLinks";
import { applyTheme, themeFor } from "@/lib/appTheme";
import { useAuth } from "@/hooks/useAuth";
// Aliased to a stub in native builds: the partner desk is desktop only
import McfcPortal from "@/pages/McfcPortal";
// The reading half of that desk, which does ship in the apps
import DeskJourneys from "./pages/DeskJourneys";
import NotFound from "./pages/NotFound";

const queryClient = new QueryClient();

// mcfc.apexiavip.com serves the partner travel desk at the root
const isMcfcHost =
  typeof window !== "undefined" && window.location.hostname.startsWith("mcfc.");

// Invite/recovery email links land on the site root (Lovable Cloud manages the
// redirect allowlist); route them to the right screen based on the link type.
const AuthLinkRedirect = () => {
  const navigate = useNavigate();
  useEffect(() => {
    if (initialAuthType === "invite") {
      navigate("/welcome", { replace: true });
    } else if (initialAuthType === "recovery") {
      navigate("/login", { replace: true });
    } else if (initialAuthError) {
      // Expired or invalid link: /welcome explains and points to reset
      navigate("/welcome", { replace: true });
    }
  }, [navigate]);
  return null;
};

/**
 * Paints each screen the right way round.
 *
 * On a route change rather than once at startup, because the brochure and the
 * app live at the same address and a member can walk from one to the other.
 */
const ThemeByRoute = () => {
  const { pathname } = useLocation();
  useEffect(() => {
    applyTheme(themeFor(pathname, isInstalledApp()));
  }, [pathname]);
  return null;
};

// The store apps open on the member's bookings, or on sign-in, never on the
// marketing site
const NativeHome = () => {
  const { user, profile, mfaVerified, mfaResolved, loading } = useAuth();
  if (loading || (user && !mfaResolved)) return null;
  if (!user || !mfaVerified) return <Navigate to="/login" replace />;
  // A chauffeur opens their own day, not the booking screens
  const isDriver = (profile as { is_driver?: boolean } | null)?.is_driver === true;
  return <Navigate to={isDriver ? "/driver" : "/bookings"} replace />;
};

const App = () => (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <Toaster />
      <Sonner />
      <BrowserRouter>
        <AuthProvider>
          <AuthLinkRedirect />
          <ThemeByRoute />
          <AppSidebar />
          <NativeTabBar />
          <Routes>
            <Route
              path="/"
              element={isMcfcHost ? <McfcPortal /> : isInstalledApp() ? <NativeHome /> : <Index />}
            />
            <Route path="/fleet/:slug" element={<VehicleDetail />} />
            <Route path="/login" element={<Login />} />
            <Route path="/welcome" element={<Welcome />} />
            {/* Legacy links from the password era */}
            <Route path="/reset-password" element={<Navigate to="/login" replace />} />
            <Route path="/profile" element={<Profile />} />
            <Route path="/bookings" element={<Bookings />} />
            <Route path="/admin" element={<Admin />} />
            <Route path="/privacy" element={<Privacy />} />
            <Route path="/app" element={<GetApp />} />
            <Route path="/apply" element={<Apply />} />
            <Route path="/driver" element={<Driver />} />
            <Route path="/book" element={<Book />} />
            <Route path="/mcfc" element={<McfcPortal />} />
            <Route path="/journeys" element={<DeskJourneys />} />
            {/* ADD ALL CUSTOM ROUTES ABOVE THE CATCH-ALL "*" ROUTE */}
            <Route path="*" element={<NotFound />} />
          </Routes>
        </AuthProvider>
      </BrowserRouter>
    </TooltipProvider>
  </QueryClientProvider>
);

export default App;
