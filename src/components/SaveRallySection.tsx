import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";

import { EmailSignIn } from "@/components/EmailSignIn";
import { useSession } from "@/hooks/useSession";
import { getSavedState, saveRally } from "@/lib/account.functions";

/**
 * Secondary account prompt shown below the created-Rally content. Never blocks
 * creating, sharing, or responding to a Rally.
 */
export function SaveRallySection({ id }: { id: string }) {
  const { signedIn, loading } = useSession();
  const save = useServerFn(saveRally);
  const check = useServerFn(getSavedState);

  const [saved, setSaved] = useState(false);
  const [showEmail, setShowEmail] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setSaved(false);
    if (!signedIn) return;
    let active = true;

    (async () => {
      try {
        const state = await check({ data: { id } });
        if (!active) return;
        setSaved(state.saved);
      } catch (err) {
        if (active)
          setError(
            err instanceof Error ? err.message : "Could not save this Rally.",
          );
      }
    })();

    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signedIn, id]);

  async function onSave() {
    if (!signedIn) {
      setShowEmail(true);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await save({ data: { id } });
      setSaved(true);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not save this Rally.",
      );
    } finally {
      setBusy(false);
    }
  }

  if (loading) return null;

  if (saved) {
    return (
      <section className="rally-save-section">
        <p className="text-sm text-muted-foreground">Saved to My Rallies</p>
      </section>
    );
  }

  return (
    <section className="rally-save-section">
      <h2 className="text-base font-semibold">keep this rally handy</h2>
      <p className="rally-save-copy text-sm text-muted-foreground">
        Sign in, then confirm saving this Rally to your account.
      </p>
      {error && <p className="text-sm font-medium">{error}</p>}
      {showEmail && !signedIn ? (
        <div className="rally-save-form">
          <EmailSignIn
            returnTo={`/m/${id}`}
            buttonLabel="Send sign-in email"
            onCancel={() => {
              setShowEmail(false);
            }}
          />
        </div>
      ) : (
        <button
          type="button"
          disabled={busy}
          onClick={() => void onSave()}
          className="rally-save-button border border-border px-3 py-2 text-sm font-medium disabled:opacity-50"
        >
          {busy ? "Saving…" : "Save my Rally"}
        </button>
      )}
    </section>
  );
}
