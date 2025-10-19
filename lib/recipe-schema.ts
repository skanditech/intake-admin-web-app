import { z } from "zod";

export const FieldSelectorSchema = z.object({
  css: z.string().optional(),
  xpath: z.string().optional(),
  attr: z.enum(["text", "html", "src", "href"]).optional(),
  absolute: z.boolean().optional(),
});

export const RecipeOverviewSchema = z.object({
  phase: z.literal("overview"),
  entry: z.object({ url: z.string().url() }),
  pagination: z.object({
    type: z
      .enum(["auto", "param", "link", "button", "infinite"])
      .default("auto"),
    paramKey: z.string().optional(),
    nextSelector: z.string().optional(),
    maxPages: z.number().int().positive().max(200).default(10),
  }),
  card: z.object({
    selector: z.string(),
    fields: z.object({
      title: FieldSelectorSchema.optional(),
      price: FieldSelectorSchema.optional(),
      address: FieldSelectorSchema.optional(),
      image: FieldSelectorSchema.optional(),
      detailUrl: FieldSelectorSchema.optional(),
      description: FieldSelectorSchema.optional(),
    }),
  }),
  transforms: z.record(z.any()).optional(),
  rateLimit: z
    .object({
      delayMs: z.number().int().positive(),
      maxPerMinute: z.number().int().positive(),
    })
    .optional(),
});

export type RecipeOverview = z.infer<typeof RecipeOverviewSchema>;

