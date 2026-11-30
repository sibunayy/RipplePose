import { Viewport } from './viewport/Viewport';

export function App() {
  return (
    <main data-testid="app-shell" className="app-shell">
      <h1 className="app-title">RipplePose</h1>
      <Viewport />
    </main>
  );
}
