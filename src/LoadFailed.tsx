/** Replaces a page whose code or data failed to download. A new deploy removes old files, so reloading usually fixes it. */
export function LoadFailed() {
  return (
    <p className="route-loading" role="alert">
      Could not load this page. <button onClick={() => location.reload()}>Reload</button>
    </p>
  );
}
