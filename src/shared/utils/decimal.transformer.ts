/**
 * TypeORM/pg return `numeric`/`decimal` columns as strings by default (to
 * avoid silent precision loss) — every other quantity column in this
 * codebase is a plain `int`, so this is the first place that matters. Apply
 * this to every decimal column so comparisons (e.g. below-threshold checks)
 * operate on real numbers, not lexicographic strings.
 */
export const decimalTransformer = {
  to: (value?: number | null): number | null | undefined => value,
  from: (value?: string | null): number | null | undefined =>
    value === null || value === undefined ? value : parseFloat(value),
};
