import { RouterProvider } from "react-router-dom";
import { router } from "./router";
import { AuthGate } from "./components/auth/AuthGate";
import { useSessionStore } from "./state/session";

// The next account to sign in starts on the Dashboard, not on the previous
// account's last screen.
useSessionStore.subscribe((state, previous) => {
  if (previous.user && !state.user) void router.navigate("/");
});

export default function App() {
  return (
    <AuthGate>
      <RouterProvider router={router} />
    </AuthGate>
  );
}
