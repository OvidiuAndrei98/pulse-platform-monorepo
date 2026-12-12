"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { Event, UpdateEventPayload } from "@/core/DataProvider";
import EventForm from "../../components/EventsForm";
import { useDataProvider } from "@/core/DataProviderContext";
import { useState, useEffect, useMemo, type ComponentProps } from "react";
import { useParams } from "next/navigation";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { ApiError } from "@packages/api-client/client";
import { EventManagementActions } from "../../components/EventManagementActions";
import { RequestError } from "@/components/ui/RequestFeedback";
import { dashboardEventCapabilities } from "@packages/app-core/events/dashboardEvents";
import { prepareEventTemplate } from "../eventTemplate";
import { inventoryErrorKey } from "@packages/app-core/events/ticketInventory";

export default function EditEventPage() {
  const { t } = useTranslation();
  const router = useRouter();
  const { user } = useDataProvider();
  const [event, setEvent] = useState<Event>();
  const [loading, setLoading] = useState(true);
  const params = useParams<{ eventId?: string }>();
  const [queryEventId, setQueryEventId] = useState<string>();
  const [attempt, setAttempt] = useState(0);
  const eventId = params?.eventId && params.eventId !== "mobile" ? params.eventId : queryEventId;

  useEffect(() => {
    setQueryEventId(new URLSearchParams(location.search).get("eventId") ?? "");
  }, []);

  useEffect(() => {
    if (!user || !eventId) return;
    let active = true;
    setLoading(true);
    setEvent(undefined);
    void user.handleGetOrganizerEvent(eventId).then(
      data => { if (active) setEvent(data); },
      () => undefined,
    ).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [eventId, user, attempt]);

  const handleSave = async (data: UpdateEventPayload) => {
    try {
      if (!user || !eventId) return;
      await user.handleUpdateEvent(eventId, data);
      toast.success(t("eventForm.eventSaved"));
      router.push("/dashboard/events");
    } catch (error) {
      const code = error instanceof ApiError
        ? (error.data as { code?: string } | undefined)?.code
        : undefined;
      const issue = inventoryErrorKey(code);
      toast.error(t(issue ?? "eventForm.eventSaveFailed"));
      if (!issue) console.error("Eroare la salvarea evenimentului:", error);
    }
  };

  const handleDelete = async () => {
    try {
      if (!user || !eventId) return;
      await user.handleDeleteEvent(eventId);
      toast.success(t("eventForm.eventDeleted"));
      router.push("/dashboard/events");
    } catch (error) {
      toast.error(
        error instanceof ApiError && error.status === 409
          ? t("eventForm.deleteBlocked")
          : t("eventForm.eventDeleteFailed"),
      );
      console.error("Eroare la ștergerea evenimentului:", error);
    }
  };

  const useAsTemplate = () => {
    if (!event) return;
    prepareEventTemplate(event);
    router.push("/dashboard/events/new?template=1");
  };
  const capabilities = event && dashboardEventCapabilities(event, Date.now());
  const completed = !!capabilities?.past;
  const cancellationLocked = !!capabilities?.cancellationPending || !!capabilities?.cancelled;
  const initialValues = useMemo<
    ComponentProps<typeof EventForm>["initialValues"]
  >(
    () =>
      event
        ? {
            ...event,
            status:
              completed || cancellationLocked
                ? ("completed" as const)
                : event.status === "published" || event.status === "scheduled"
                  ? event.status
                  : ("draft" as const),
          }
        : undefined,
    [event, completed, cancellationLocked],
  );

  return (
    <div className="relative bg-background pb-[max(32px,var(--native-safe-bottom))] text-foreground antialiased">
      <div className="app-page-spacing mx-auto max-w-3xl">
        <Link
          href="/dashboard/events"
          className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors"
        >
          <ArrowLeft className="h-3.5 w-3.5" />{" "}
          {t("dashboardNav.backToEvents")}
        </Link>

        <div className="mt-4 flex items-center justify-between gap-3">
          <h1 className="text-2xl font-semibold tracking-tight md:text-3xl">
            {t("eventForm.editEvent")}
          </h1>
        </div>

        {eventId === "" ? (
          <p role="alert" className="mt-6">{t("dashboardNav.missingEvent")}</p>
        ) : loading ? (
          <div className="mt-6 h-[34rem] animate-pulse rounded-lg bg-white/[0.03]" />
        ) : event ? (
          <>
            {(completed || cancellationLocked) && (
              <div className="mt-5 border-l-2 border-primary pl-4">
                <p className="text-sm font-semibold text-primary">
                  {completed
                    ? t("organizerEvents.completed")
                    : t(`eventCancellation.eventStatus.${event.status}`)}
                </p>
                <p className="mt-1 text-sm text-muted-foreground">
                  {completed
                    ? t("eventForm.completedReadOnly")
                    : t("eventCancellation.locked")}
                </p>
              </div>
            )}
            <EventForm
              mode="edit"
              onSubmit={handleSave}
              initialValues={initialValues}
              readOnly={completed || cancellationLocked}
              onDelete={
                completed || cancellationLocked ? undefined : handleDelete
              }
              onUseAsTemplate={
                capabilities?.canUseTemplate
                  ? useAsTemplate
                  : undefined
              }
              administration={<EventManagementActions event={event} readOnly={completed || cancellationLocked}
                onRequested={() => setEvent(current => current ? { ...current, status: "cancel_pending" } : current)} />}
            />
          </>
        ) : (
          <RequestError className="mt-6" message={t("eventForm.loadFailed")} onRetry={() => setAttempt(value => value + 1)} />
        )}
      </div>
    </div>
  );
}
