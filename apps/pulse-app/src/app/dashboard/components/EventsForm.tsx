import * as z from "zod";
import { eventCategories } from "@packages/app-core/events/categories";
import { formatToDatetimeLocal } from "@packages/app-core/events/dateTimeValues";
import { stockFloor } from "@packages/app-core/events/ticketInventory";
import { editableOffers } from "@packages/app-core/events/ticketOffers";
import i18n from "@/i18n";

const offerLimits = z.object({startsAt:z.string(),endsAt:z.string(),limit:z.number().int(),perOrder:z.number().int()});
export const ticketTypeSchema = z
  .object({
    id: z
      .string()
      .uuid(i18n.t("formValidation.invalidTicketId"))
      .optional()
      .or(z.literal("").transform(() => undefined))
      .or(z.null().transform(() => undefined)),
    name: z.string().min(2, i18n.t("formValidation.ticketNameShort")),
    priceRon: z.coerce.number().int(i18n.t("ticketForm.wholeNumber"))
      .min(0, i18n.t("formValidation.priceNegative"))
      .max(2147483647, i18n.t("ticketForm.wholeNumber")),
    capacity: z.coerce
      .number()
      .int(i18n.t("ticketForm.wholeNumber"))
      .max(2147483647, i18n.t("ticketForm.wholeNumber"))
      .min(1, i18n.t("formValidation.capacityMinimum")),
    description: z
      .string()
      .max(1000, i18n.t("formValidation.descriptionLong"))
      .optional(),
    startSales: z.string().min(1, i18n.t("formValidation.salesStartRequired")),
    endSales: z.string().min(1, i18n.t("formValidation.salesEndRequired")),
    ticketsSold: z.number().optional(),
    groupOffer: offerLimits.extend({size:z.number().int(),totalPriceRon:z.number().int().optional(),
      discountPercent:z.number().int().optional(),individualSales:z.boolean()}).optional(),
    accessPolicy:offerLimits.optional(),
    accessCode:z.string().optional(),
    clearGroupOffer:z.boolean().optional(),
    clearAccessPolicy:z.boolean().optional(),
    sessionIds: z.array(z.string().uuid()).optional(),
  })
  .refine((ticket) => ticket.capacity >= stockFloor(ticket), {
    message: i18n.t("ticketForm.stockFloor"),
    path: ["capacity"],
  })
  .refine((data) => new Date(data.endSales) > new Date(data.startSales), {
    message: i18n.t("formValidation.salesEndAfterStart"),
    path: ["endSales"],
  });

export const lineupArtistSchema = z.object({
  id: z.string().optional(),
  name: z.string().min(1, i18n.t("formValidation.artistNameRequired")).max(120),
  imageUrl: z.string().optional().default(""),
  stage: z.string().max(120).optional().default(""),
  performanceTime: z.string().max(40).optional().default(""),
  spotifyUrl: z.string().optional().default(""),
  isHeadliner: z.boolean().default(false),
  source: z.enum(["SPOTIFY", "MANUAL"]),
});

export const eventFormSchema = z
  .object({
    title: z.string().min(3, i18n.t("formValidation.titleShort")),
    category: z.string().min(1, i18n.t("formValidation.categoryRequired")),
    startTime: z.string().min(1, i18n.t("formValidation.startRequired")),
    endTime: z.string().min(1, i18n.t("formValidation.endRequired")),
    accessStartsAt: z.string().optional(),
    accessEndsAt: z.string().optional(),
    locationName: z.string().min(1, i18n.t("formValidation.locationRequired")),
    city: z.string().min(1, i18n.t("formValidation.cityRequired")),
    vibe: z.string().min(1, i18n.t("formValidation.vibeRequired")),
    latitude: z.coerce.number({
      error: i18n.t("formValidation.latitudeRequired"),
    }),
    longitude: z.coerce.number({
      error: i18n.t("formValidation.longitudeRequired"),
    }),
    locationSelection:z.custom<import("@packages/app-core/venues/domain").Selection>().optional(),
    locationAddress:z.string().optional(),
    googlePlaceId: z.string(),
    description: z.string().min(10, i18n.t("formValidation.descriptionShort")),
    bannerUrl: z
      .string()
      .url(i18n.t("formValidation.invalidUrl"))
      .optional()
      .or(z.literal("").transform(() => undefined)),
    status: z
      .enum(["draft", "scheduled", "published", "completed"])
      .default("draft"),
    publishAt: z.string().optional(),
    ticketingMode: z.enum(["spottr", "external"]).default("spottr"),
    externalTicketUrl: z.string().max(2048).optional().default(""),
    organizerAbsorbsServiceFee: z.boolean().default(false),
    vatPercentage: z.number().optional(),
    ticketTypes: z.array(ticketTypeSchema),
    program: z.object({
      mode: z.enum(["single","continuous","daily"]),
      sessions: z.array(z.object({
        id: z.string().uuid(), date: z.string(), startTime: z.string(), endTime: z.string(),
        lastEntryAt: z.string().optional(), cancelled: z.boolean().optional(),
      })).max(128),
    }).optional(),
    ticketTypesRevision: z.string().optional(),
    removedTicketTypeIds: z.array(z.string().uuid()).optional(),
    lineup: z.array(lineupArtistSchema).default([]),
  })
  .superRefine((data, context) => {
    if (data.ticketingMode === "external") {
      if (data.ticketTypes.some(ticket => ticket.id) || data.removedTicketTypeIds?.length) {
        context.addIssue({ code: "custom", path: ["externalTicketUrl"], message: i18n.t("ticketForm.externalLocked") });
      }
      try {
        const externalURL = new URL(data.externalTicketUrl || "");
        if (externalURL.protocol !== "https:" || externalURL.username || externalURL.password) throw new Error();
      } catch {
        context.addIssue({
          code: "custom",
          path: ["externalTicketUrl"],
          message: i18n.t("ticketForm.externalUrlRequired"),
        });
      }
      return;
    }
    if (data.vatPercentage !== 21 && data.vatPercentage !== 11 && data.vatPercentage !== 0) {
      context.addIssue({
        code: "custom",
        path: ["vatPercentage"],
        message: i18n.t("ticketForm.vatRequired"),
      });
    }
  })
  .refine((data) => new Date(data.endTime) > new Date(data.startTime), {
    message: i18n.t("formValidation.endAfterStart"),
    path: ["endTime"],
  })
  .refine(
    (data) =>
      data.status !== "scheduled" ||
      Boolean(data.publishAt && new Date(data.publishAt) > new Date()),
    {
      message: i18n.t("formValidation.publishTimeFuture"),
      path: ["publishAt"],
    },
  );

export type EventFormValues = z.infer<typeof eventFormSchema>;

type EventFormProps = {
  initialValues?: Partial<
    Omit<EventFormValues, "startTime" | "endTime" | "lineup">
  > & {
    startTime?: string;
    endTime?: string;
    lineup?: Array<Partial<EventFormValues["lineup"][number]>>;
  };
};

const formatToISO = (value: string) =>
  value ? new Date(value).toISOString() : "";

export function getDefaultValues(
  values?: EventFormProps["initialValues"],
  formatTime: typeof formatToDatetimeLocal = formatToDatetimeLocal,
): EventFormValues {
  return {
    title: values?.title || "",
    category: values?.category || eventCategories[0] || "",
    startTime: formatTime(values?.startTime),
    endTime: formatTime(values?.endTime),
    accessStartsAt: values?.accessStartsAt && formatTime(values.accessStartsAt),
    accessEndsAt: values?.accessEndsAt && formatTime(values.accessEndsAt),
    locationName: values?.locationName || "",
    city: values?.city || "",
    vibe: values?.vibe || "",
    latitude: values?.latitude ?? NaN,
    longitude: values?.longitude ?? NaN,
    locationSelection:values?.locationSelection, locationAddress:values?.locationAddress,
    googlePlaceId: values?.googlePlaceId || "",
    description: values?.description || "",
    bannerUrl: values?.bannerUrl || undefined,
    status: values?.status || "draft",
    publishAt: formatTime(values?.publishAt),
    ticketingMode: values?.externalTicketUrl ? "external" : "spottr",
    externalTicketUrl: values?.externalTicketUrl || "",
    organizerAbsorbsServiceFee: values?.organizerAbsorbsServiceFee ?? false,
    vatPercentage: values?.vatPercentage,
    ticketTypesRevision: values?.ticketTypesRevision,
    program: values?.program && { ...values.program, sessions: values.program.sessions.map(s => ({
      ...s, startTime:formatTime(s.startTime), endTime:formatTime(s.endTime), lastEntryAt:s.lastEntryAt && formatTime(s.lastEntryAt),
    })) },
    removedTicketTypeIds: [],
    ticketTypes:
      values?.ticketTypes?.map((ticket) => ({
        ...editableOffers(ticket,false,formatTime),
        id: ticket.id,
        sessionIds: ticket.sessionIds,
        name: ticket.name || "",
        priceRon: ticket.priceRon ?? 0,
        capacity: ticket.capacity ?? 100,
        description: ticket.description || "",
        ticketsSold: ticket.ticketsSold ?? 0,
        startSales: formatTime(ticket.startSales),
        endSales: formatTime(ticket.endSales),
      })) || [],
    lineup:
      values?.lineup?.map((artist) => ({
        id: artist.id,
        name: artist.name || "",
        imageUrl: artist.imageUrl || "",
        stage: artist.stage || "",
        performanceTime: artist.performanceTime || "",
        spotifyUrl: artist.spotifyUrl || "",
        isHeadliner: artist.isHeadliner ?? false,
        source: artist.source || "MANUAL",
      })) || [],
  };
}

export function eventSubmission(data: EventFormValues, isCreate: boolean) {
  const { ticketingMode, ticketTypesRevision, removedTicketTypeIds, ...eventData } = data;
  return {
    ...eventData,
    ...(!isCreate && ticketTypesRevision && { ticketTypesRevision, removedTicketTypeIds }),
    status: data.status,
    startTime: formatToISO(data.startTime),
    endTime: formatToISO(data.endTime),
    publishAt:
      data.status === "scheduled" && data.publishAt
        ? formatToISO(data.publishAt)
        : undefined,
    externalTicketUrl: ticketingMode === "external" ? data.externalTicketUrl : undefined,
    vatPercentage: ticketingMode === "external" ? undefined : data.vatPercentage,
    organizerAbsorbsServiceFee: ticketingMode === "external" ? false : data.organizerAbsorbsServiceFee,
    ticketTypes:
      ticketingMode === "external"
        ? []
        : data.ticketTypes.map(({ ticketsSold, ...ticket }) => ({
            ...ticket,
            startSales: formatToISO(ticket.startSales),
            endSales: formatToISO(ticket.endSales),
          })),
    lineup: data.lineup.map(({ id: _id, ...artist }) => artist),
  };
}
