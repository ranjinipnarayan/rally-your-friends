import { importBookmark } from "@/lib/rally.functions";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useCallback, useEffect, useRef, useState } from "react";

import { PlaceInput } from "@/components/PlaceInput";
import { EmailSignIn } from "@/components/EmailSignIn";
import { DeletedRally } from "@/components/DeletedRally";
import { RallyFinish } from "@/components/RallyFinish";
import { PlanCardLap } from "@/components/PlanCardLap";
import { RallyCard } from "@/components/RallyCard";
import { SaveRallySection } from "@/components/SaveRallySection";
import { useSession } from "@/hooks/useSession";
import { CalendarButton } from "@/components/CalendarButton";
import {
  deleteRally,
  getCreatorView,
  updateRally,
} from "@/lib/rally.functions";
import {
  CONSENSUS_LABEL,
  NEXT_ACTION_LABEL,
  formatFinalMessage,
  STATUS_LABEL,
  type RallyView,
  type ResponseView,
  formatDateTime,
  leadingCandidate,
  toLocalInputValue,
} from "@/lib/rally-shared";

export const Route = createFileRoute("/m/$creatorToken")({
  validateSearch: (search: Record<string, unknown>) => ({
    created:
      search["created"] === true || search["created"] === "true"
        ? true
        : undefined,
  }),
  head: () => ({
    meta: [
      { title: "Your Rally" },
      {
        name: "description",
        content: "Private page to share your Rally and see responses.",
      },
      { name: "robots", content: "noindex" },
      { property: "og:title", content: "Your Rally" },
      {
        property: "og:description",
        content: "Private management page for your Rally.",
      },
    ],
  }),
  component: CreatorPage,
});

function CreatorPage() {
  const navigate = useNavigate();
  const { creatorToken: id } = Route.useParams();
  const exchange = useServerFn(importBookmark);
  const [pages, setPages] = useState<string[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const cursor = pages.at(-1);
  useEffect(() => setPages([]), [id]);
  const { signedIn, email, loading: sessionLoading } = useSession();

  const load = useServerFn(getCreatorView);
  const update = useServerFn(updateRally);
  const remove = useServerFn(deleteRally);

  const [loading, setLoading] = useState(true);
  const [deleted, setDeleted] = useState(false);
  const [rally, setRally] = useState<RallyView | null>(null);
  const [responses, setResponses] = useState<ResponseView[]>([]);
  const [activity, setActivity] = useState("");
  const [finalTime, setFinalTime] = useState("");
  const [finalLocation, setFinalLocation] = useState("");
  const [copied, setCopied] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestNumber = useRef(0);

  const refresh = useCallback(async () => {
    const request = ++requestNumber.current;
    let view;
    try {
      if (/^[a-z0-9]{16,64}$/.test(id)) {
        const uuid = await exchange({ data: id });
        if (request !== requestNumber.current) return;
        if (!uuid) {
          setLoading(false);
          return;
        }
        try {
          localStorage.removeItem("rally-save-" + id);
        } catch {
          /* optional legacy cleanup */
        }
        await navigate({
          to: "/m/$creatorToken",
          params: { creatorToken: uuid },
          search: { created: undefined },
          replace: true,
        });
        return;
      }
      if (!/^[a-f0-9-]{36}$/i.test(id)) {
        setLoading(false);
        return;
      }
      view = await load({ data: { id, cursor } });
    } catch (err) {
      if (request !== requestNumber.current) return;
      throw err;
    }
    if (request !== requestNumber.current) return;
    setRally(view.rally);
    setDeleted("deleted" in view && !!view.deleted);
    setResponses(view.responses);
    setNext(view.nextCursor);
    if (view.rally) {
      setActivity(view.rally.activity);
      const time = view.rally.finalTime ?? view.rally.startsAt;
      setFinalTime(time ? toLocalInputValue(new Date(time)) : "");
      setFinalLocation(view.rally.finalLocation ?? view.rally.location ?? "");
    }
    setError(null);
    setLoading(false);
  }, [id, load, cursor, exchange, navigate]);

  useEffect(() => {
    if (sessionLoading) return;
    setLoading(true);
    setRally(null);
    setEditing(false);
    refresh().catch((err) => {
      setError(
        err instanceof Error ? err.message : "Could not load this Rally.",
      );
      setLoading(false);
    });
    return () => {
      requestNumber.current += 1;
    };
  }, [refresh, signedIn, email, sessionLoading]);

  useEffect(() => {
    const refreshVisible = () => {
      if (
        document.visibilityState !== "visible" ||
        editing ||
        busy ||
        sessionLoading
      )
        return;
      void refresh().catch((err) =>
        setError(
          err instanceof Error ? err.message : "Could not refresh this Rally.",
        ),
      );
    };
    window.addEventListener("focus", refreshVisible);
    document.addEventListener("visibilitychange", refreshVisible);
    const interval = window.setInterval(refreshVisible, 60_000);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", refreshVisible);
      document.removeEventListener("visibilitychange", refreshVisible);
    };
  }, [refresh, editing, busy, sessionLoading]);

  const inviteUrl = rally?.publicUrl ?? "";
  async function copy(value: string, label: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(label);
      setTimeout(() => setCopied(null), 1500);
    } catch {
      setCopied(null);
      setError("Could not copy automatically. Select and copy the text below.");
    }
  }

  async function share() {
    await copy(inviteUrl, "invite");
  }

  async function patch(payload: {
    finalTime?: string | null;
    finalLocation?: string | null;
    activity?: string;
    timeMode?: "specific" | "poll";
    startsAt?: string | null;
    locationMode?: "specific" | "open";
    location?: string | null;
    action?: "save" | "publish" | "confirm";
  }) {
    setBusy(true);
    setError(null);
    try {
      await update({ data: { id, action: "save", ...payload } });
      await refresh();
      return true;
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not update this Rally.",
      );
      return false;
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <Shell>Loading…</Shell>;

  if (!rally) {
    if (deleted && !error)
      return (
        <Shell>
          <DeletedRally />
        </Shell>
      );
    return (
      <Shell>
        <h1 className="text-lg font-bold">
          {error ? "Your Rally" : "This link isn’t valid"}
        </h1>
        <p
          role={error ? "alert" : undefined}
          className="mt-2 text-sm text-muted-foreground"
        >
          {error ??
            "The management link may be mistyped or the Rally was removed."}
        </p>
        {error && !signedIn && (
          <div className="mt-4">
            <EmailSignIn
              returnTo={`/m/${id}`}
              buttonLabel="Send sign-in email"
            />
          </div>
        )}
        {error && (
          <button
            type="button"
            onClick={() =>
              void refresh().catch((err) =>
                setError(
                  err instanceof Error
                    ? err.message
                    : "Could not load this Rally.",
                ),
              )
            }
            className="mt-3 border border-border px-3 py-2 text-sm"
          >
            Try again
          </button>
        )}
      </Shell>
    );
  }

  const isPoll = rally.timeMode === "poll";
  const isDraft = rally.status === "draft";
  const canEdit = isDraft || rally.status === "open";
  const leader = isPoll ? leadingCandidate(rally.candidates, responses) : null;
  const currentRally = rally;

  async function toggleEdit() {
    if (!editing) {
      setEditing(true);
      return;
    }
    const time = finalTime ? new Date(finalTime).toISOString() : null;
    const location = finalLocation.trim() || null;
    const saved = await patch(
      isDraft
        ? {
            activity: activity.trim() || "Let's hang out",
            timeMode: time ? "specific" : currentRally.timeMode,
            startsAt: time,
            locationMode: location ? "specific" : "open",
            location,
          }
        : { finalTime: time, finalLocation: location },
    );
    if (saved) setEditing(false);
  }

  function responseTime(r: ResponseView): string | null {
    if (isPoll) {
      const c = currentRally.candidates.find((cand) =>
        r.available.includes(cand.id),
      );
      return c ? c.startsAt : null;
    }
    return currentRally.startsAt ?? null;
  }

  async function applyFromResponse(
    r: ResponseView,
    opts: { time?: boolean; place?: boolean },
  ) {
    const payload: {
      finalTime?: string | null;
      finalLocation?: string | null;
    } = {};
    if (opts.time) {
      const t = responseTime(r);
      if (t) {
        payload.finalTime = new Date(t).toISOString();
        setFinalTime(toLocalInputValue(new Date(t)));
      }
    }
    if (opts.place) {
      const place = r.suggestions[0];
      if (place) {
        payload.finalLocation = place;
        setFinalLocation(place);
      }
    }
    if (Object.keys(payload).length === 0) return;
    await patch(payload);
  }

  const shareTime = rally.finalTime ?? rally.startsAt;
  const shareLocation = rally.finalLocation ?? rally.location;
  const shareMessage =
    rally.finalMessage && shareTime && shareLocation
      ? formatFinalMessage(
          rally.activity,
          shareTime,
          shareLocation,
          rally.publicUrl,
          rally.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
        )
      : rally.finalMessage;

  return (
    <Shell>
      <h1 className="flex items-center gap-2 text-lg font-bold">
        Your Rally <RallyFinish />
      </h1>
      <p className="mb-4 mt-1 text-sm text-muted-foreground">
        {STATUS_LABEL[rally.status]} · {responses.length}{" "}
        {responses.length === 1 ? "response" : "responses"}
      </p>
      {rally.nextAction !== "none" && (
        <p className="rally-next mb-3 text-sm" aria-live="polite">
          Next: {NEXT_ACTION_LABEL[rally.nextAction]}
        </p>
      )}
      <PlanCardLap>
        <RallyCard
          rally={rally}
          editing={editing}
          onEdit={canEdit && !busy ? () => void toggleEdit() : undefined}
        >
          <div className="space-y-3">
            {isDraft && (
              <label className="block space-y-1">
                <span className="text-sm font-medium">Plan</span>
                <input
                  value={activity}
                  maxLength={200}
                  onChange={(e) => setActivity(e.target.value)}
                  className="w-full border border-border px-3 py-2 text-base"
                />
              </label>
            )}
            <label className="block space-y-1">
              <span className="text-sm font-medium">Time</span>
              <input
                type="datetime-local"
                value={finalTime}
                onChange={(e) => setFinalTime(e.target.value)}
                className="w-full border border-border px-3 py-2 text-base"
              />
            </label>
            {isPoll && rally.candidates.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {rally.candidates.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() =>
                      setFinalTime(toLocalInputValue(new Date(c.startsAt)))
                    }
                    className="border border-border px-2 py-1 text-xs"
                  >
                    {formatDateTime(c.startsAt)}
                  </button>
                ))}
              </div>
            )}
            <div className="space-y-1">
              <span className="text-sm font-medium">Location</span>
              <PlaceInput
                value={finalLocation}
                onChange={setFinalLocation}
                placeholder="Search a place or address"
                ariaLabel="Location"
              />
            </div>
          </div>
        </RallyCard>
      </PlanCardLap>

      <div className="rally-management">
        <p className="management-label">manage this rally</p>
        <section className="mt-6 space-y-2">
          {rally.publishedAt && (
            <>
              <h2 className="text-base font-semibold">
                Share with your friends
              </h2>
              <input
                readOnly
                aria-label="Public Rally link"
                value={inviteUrl}
                className="w-full border border-border px-3 py-2 text-sm"
              />
              <button
                type="button"
                onClick={share}
                className="rally-copy-link w-full border border-border bg-foreground px-4 py-3 text-base font-medium text-background"
              >
                {copied === "invite" ? "Copied" : "Copy attendee link"}
              </button>
            </>
          )}

          <p className="text-sm">
            Bookmark this page to return. Guest access lasts up to 90 days in
            this browser and ends if cookies are cleared. Save to your account
            for lasting access.
          </p>
        </section>

        <section className="mt-6">
          <h2 className="text-base font-semibold">
            Responses ({responses.length}
            {next || cursor ? " on this page" : ""})
          </h2>
          <nav className="flex gap-4" aria-label="Response pages">
            {cursor && (
              <button onClick={() => setPages((p) => p.slice(0, -1))}>
                Previous responses
              </button>
            )}
            {next && (
              <button onClick={() => setPages((p) => [...p, next])}>
                Next responses
              </button>
            )}
          </nav>
          {responses.length === 0 ? (
            <p className="mt-1 text-sm text-muted-foreground">
              No responses yet.
            </p>
          ) : (
            <ul className="mt-2 space-y-3">
              {responses.map((r) => {
                const time = responseTime(r);
                const place = r.suggestions[0] ?? null;
                const changesTime = Boolean(
                  time &&
                  new Date(time).getTime() !==
                    new Date(rally.finalTime ?? rally.startsAt ?? "").getTime(),
                );
                const changesPlace = Boolean(
                  place &&
                  place.trim().toLowerCase() !==
                    (rally.finalLocation ?? rally.location ?? "")
                      .trim()
                      .toLowerCase(),
                );
                return (
                  <li key={r.id} className="border border-border p-2 text-sm">
                    <p className="font-medium">{r.name}</p>
                    <p>{r.consensus ? CONSENSUS_LABEL[r.consensus] : "—"}</p>
                    {isPoll && (
                      <ul className="mt-1">
                        {rally.candidates.map((c) => (
                          <li key={c.id}>
                            {r.available.includes(c.id) ? "✓" : "✕"}{" "}
                            {formatDateTime(c.startsAt)}
                          </li>
                        ))}
                      </ul>
                    )}
                    {r.note && <p className="mt-1">Note: {r.note}</p>}
                    {r.suggestions.length > 0 && (
                      <p className="mt-1">
                        Suggested place: {r.suggestions.join(", ")}
                      </p>
                    )}
                    {(r.timeSuggestions?.length ?? 0) > 0 && (
                      <div className="mt-1">
                        <p className="font-medium">Suggested new times</p>
                        <ul className="mt-1 space-y-1">
                          {(r.timeSuggestions ?? []).map((t) => (
                            <li
                              key={t}
                              className="flex items-center justify-between gap-2"
                            >
                              <span>{formatDateTime(t)}</span>
                              {canEdit && (
                                <button
                                  type="button"
                                  disabled={busy || editing}
                                  onClick={() => {
                                    setFinalTime(
                                      toLocalInputValue(new Date(t)),
                                    );
                                    void patch({
                                      finalTime: new Date(t).toISOString(),
                                    });
                                  }}
                                  className="border border-border px-2 py-1 text-xs disabled:opacity-50"
                                >
                                  Use this time
                                </button>
                              )}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {canEdit && (changesTime || changesPlace) && (
                      <div className="mt-2 flex flex-wrap gap-2">
                        {changesTime && (
                          <button
                            type="button"
                            disabled={busy || editing}
                            onClick={() =>
                              void applyFromResponse(r, { time: true })
                            }
                            className="border border-border px-2 py-1 text-xs disabled:opacity-50"
                          >
                            Use this time
                          </button>
                        )}
                        {changesPlace && (
                          <button
                            type="button"
                            disabled={busy || editing}
                            onClick={() =>
                              void applyFromResponse(r, { place: true })
                            }
                            className="border border-border px-2 py-1 text-xs disabled:opacity-50"
                          >
                            Use this place
                          </button>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {isPoll && !cursor && !next && (
          <section className="mt-6">
            <h2 className="text-base font-semibold">Leading time</h2>
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm">
                {leader
                  ? `${formatDateTime(leader.candidate.startsAt)} — ${leader.count} available`
                  : "No votes yet."}
              </p>
              {leader && canEdit && !isDraft && (
                <button
                  type="button"
                  disabled={busy || editing}
                  onClick={() => {
                    const iso = new Date(
                      leader.candidate.startsAt,
                    ).toISOString();
                    setFinalTime(
                      toLocalInputValue(new Date(leader.candidate.startsAt)),
                    );
                    void patch({ finalTime: iso });
                  }}
                  className="border border-border px-2 py-1 text-xs"
                >
                  Use this time
                </button>
              )}
            </div>
          </section>
        )}

        <section className="mt-6 space-y-2">
          {error && (
            <p role="alert" className="text-sm font-medium">
              {error}
            </p>
          )}
          {isDraft && (
            <>
              <p className="text-sm text-muted-foreground">
                This draft is private until you publish it.
              </p>
              <button
                type="button"
                disabled={busy || editing}
                onClick={() => void patch({ action: "publish" })}
                className="w-full border border-border bg-foreground px-4 py-3 text-base font-medium text-background disabled:opacity-50"
              >
                Publish Rally
              </button>
            </>
          )}
          {rally.status === "open" && (
            <button
              type="button"
              disabled={busy || editing || !finalTime || !finalLocation.trim()}
              onClick={() =>
                void patch({
                  finalTime: finalTime
                    ? new Date(finalTime).toISOString()
                    : null,
                  finalLocation: finalLocation.trim() || null,
                  action: "confirm",
                })
              }
              className="w-full border border-border bg-foreground px-4 py-3 text-base font-medium text-background disabled:opacity-50"
            >
              Confirm plan
            </button>
          )}
          {editing ? (
            <p className="text-xs text-muted-foreground">
              Use the save icon on your plan to save your changes first.
            </p>
          ) : (
            rally.status === "open" &&
            (!finalTime || !finalLocation.trim()) && (
              <p className="text-xs text-muted-foreground">
                Choose the final time and place before confirming.
              </p>
            )
          )}

          {shareMessage && (
            <div className="rally-final-share">
              <p className="text-sm font-semibold">Final plan to share</p>
              <p className="rally-final-preview whitespace-pre-line break-words">
                {shareMessage}
              </p>
              <div className="rally-final-actions">
                <button
                  type="button"
                  onClick={() => void copy(shareMessage!, "final")}
                  className="border border-border bg-foreground px-3 py-2 text-sm font-medium text-background"
                >
                  {copied === "final" ? "Copied" : "Copy final message"}
                </button>
                {rally.status === "confirmed" && (
                  <CalendarButton
                    rally={rally}
                    url={inviteUrl || undefined}
                    className="border border-border px-3 py-2 text-sm"
                  />
                )}
              </div>
            </div>
          )}
          {rally.status === "confirmed" && !rally.finalMessage && (
            <CalendarButton
              rally={rally}
              url={inviteUrl || undefined}
              className="border border-border px-3 py-2 text-sm"
            />
          )}
        </section>

        <button
          type="button"
          disabled={busy}
          onClick={async () => {
            if (
              !window.confirm(
                "Permanently delete this Rally and all its responses? Its links will stop working. This cannot be undone.",
              )
            )
              return;
            setBusy(true);
            setError(null);
            try {
              await remove({ data: { id } });
              ++requestNumber.current;
              await navigate({ to: signedIn ? "/my-rallies" : "/" });
            } catch (err) {
              setError(
                err instanceof Error
                  ? err.message
                  : "Could not delete this Rally.",
              );
            } finally {
              setBusy(false);
            }
          }}
          className="rally-delete mt-4 text-xs text-muted-foreground underline underline-offset-4 disabled:opacity-50"
        >
          Delete Rally
        </button>
      </div>
      <SaveRallySection id={id} />
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="rally-page rally-manage mx-auto max-w-md px-4 py-6">
      {children}
    </main>
  );
}
