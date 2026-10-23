/**
 * The single source of asset-key truth.
 *
 * Keys, filenames and seeds are **derived** from the domain constants (`CITY_DISTRICTS`,
 * `BUILDING_CATALOG`, `OVERSEER_PORTRAIT_IDS`, `RESOURCE_ICON_SUBJECTS`, `OVERSEER_ARCHETYPES`,
 * `DISTRICT_KINDS`) so the `docs/ART-BIBLE.md` §7 naming rule cannot drift from the game model.
 * Resolutions and aspects come from the ART-BIBLE §6 table; prompts come from `./prompts.js`.
 */
import { z } from 'zod';
import { VEHICLE_IDS } from '../building/index.js';
import {
  CITY_DISTRICTS,
  DISTRICT_KINDS,
  LOCATION_ICONS,
  type DistrictKind,
} from '../city/index.js';
import { OVERSEER_ARCHETYPES, type OverseerArchetype } from '../overseer.js';
import { OFFICER_PORTRAIT_IDS, OVERSEER_PORTRAIT_IDS } from '../roles.js';
import { RESOURCE_KEYS, type ResourceKey } from '../resources.js';
import { UNIT_CATALOG, UNIT_IDS } from '../units/index.js';
import {
  ARCHETYPE_ICON_SUBJECTS,
  DISTRICT_KIND_ICON_SUBJECTS,
  LOCATION_ICON_SUBJECTS,
  VEHICLE_ICON_SUBJECTS,
  DISTRICT_SUBJECTS,
  FRAMING,
  OFFICER_SUBJECTS,
  PLATE_SUBJECTS,
  PORTRAIT_SUBJECTS,
  RESOURCE_ICON_SUBJECTS,
  UI_SUBJECTS,
  UNIT_SUBJECTS,
} from './prompts.js';

/** ART-BIBLE §7: the `class` segment of every filename. */
export const ASSET_CLASSES = [
  'portrait',
  'officer',
  'district',
  'plate',
  'plane',
  'building',
  'unit',
  'vehicle',
  'ui',
  'icon',
  'splash',
  'lut',
] as const;
export const AssetClassSchema = z.enum(ASSET_CLASSES);
export type AssetClass = z.infer<typeof AssetClassSchema>;

/**
 * ART-BIBLE §6: aspect ratios are fixed; changing one is a layout change.
 *
 * `21:10` is the three room plates', and it is the shape of the screen rather than a taste: strip
 * the standing bar and the scenery switcher off a browser window and what is left runs between 1.92
 * and 2.54 wide-to-tall, so 2.1 sits in the middle of that and a painting at 2.1 fills an ordinary
 * desktop frame whole. Before it, all three were painted at their own shapes and every one of them
 * was either cropped, squashed or letterboxed to fit.
 *
 * `2.36:1` is the Bar's, and it is the exception that proves the rule: the maintainer delivered that
 * room at its own shape rather than at 21:10, so it is carried at that shape rather than cropped
 * or stretched to join the other two. The label is the master's own ratio, not a chosen one.
 *
 * That this enum has to change at all is the point of it. The eleven building sites are positions
 * on the district painting, so its shape changing is a layout change and not a detail: every
 * outline had to be re-traced against the new art, and the enum is where that gets noticed.
 */
export const AssetAspectSchema = z.enum(['3:4', '1:1', '16:9', '21:10', '2.36:1', '4:5']);
export type AssetAspect = z.infer<typeof AssetAspectSchema>;

/** ADR 0001 §6.1: the backends `scripts/gen-art.ts` knows how to drive. */
export const ImageBackendNameSchema = z.enum(['fal', 'openai']);
export type ImageBackendName = z.infer<typeof ImageBackendNameSchema>;

/** What a backend is actually asked to render: see {@link AssetSpec.source}. */
export const AssetSourceSchema = z.object({
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  alpha: z.boolean(),
});
export type AssetSource = z.infer<typeof AssetSourceSchema>;

/**
 * A declared master→delivery step the AssetPack encode stage (ADR 0001 §4.1) must apply.
 *
 * - `downscale`: resample the master to the ART-BIBLE §6 delivery resolution.
 * - `matte`: cut an alpha channel out of an opaque master.
 * - `trim`: crop a keyed master to its own alpha bounding box.
 *
 * The first two exist because no text-to-image parameter delivers the result directly. Declaring
 * them makes the substitution deliberate and auditable rather than something a backend does
 * silently.
 *
 * `trim` exists because a cutout's *file* is not its artwork. The delivered structures carry
 * between 11 and 105 px of empty canvas under their feet, and a scene that stands them on a ground
 * line has no way to know which, so a bottom-aligned row of them stands at eleven different
 * heights. Cropping to the alpha box makes the file mean the building, which is what every consumer
 * of a cutout already assumes.
 */
export const POST_PROCESS_STEPS = ['downscale', 'matte', 'trim'] as const;

/**
 * How a master that is not already the delivery shape is brought to it.
 *
 * - `crop`: the delivery is exactly `width × height`. A master of another aspect is centre-cropped
 *   to it, losing whatever sat outside the frame. Right for anything the layout gives a fixed box:
 *   an icon, a portrait, a full-bleed plate.
 * - `contain`: `width × height` is a *bounding box*. The master keeps its own aspect and is scaled
 *   until its longest side meets the bound, so nothing is ever cut. Right for a cutout that the
 *   scene positions rather than fills: a wide greenhouse and a tall tower are both correct, and
 *   cropping either to a square would be the pipeline overruling the drawing.
 */
export const ASSET_FITS = ['crop', 'contain'] as const;
export const AssetFitSchema = z.enum(ASSET_FITS);
export type AssetFit = z.infer<typeof AssetFitSchema>;
export const PostProcessStepSchema = z.enum(POST_PROCESS_STEPS);
export type PostProcessStep = z.infer<typeof PostProcessStepSchema>;

export interface BackendCapabilities {
  /** The resolutions the backend accepts, or `null` when it takes an arbitrary size. */
  sizes: readonly (readonly [width: number, height: number])[] | null;
  /** ART-BIBLE §6: whether it can return a master with a real alpha channel. */
  alpha: boolean;
}

/**
 * ADR 0001 §6.1: what each backend can actually be asked for. This is capability data, not a
 * preference: prose in the FRAMING block is neither a size nor a transparency parameter, so an
 * asset whose {@link AssetSpec.source} no backend satisfies cannot be generated at all.
 */
export const BACKEND_CAPABILITIES: Readonly<Record<ImageBackendName, BackendCapabilities>> = {
  // FLUX.2 [pro] documents no transparency parameter of any kind (verified, ADR §6.1.1).
  // `null` is an approximation: `image_size` is not arbitrary but bounded: 256-2560 per side,
  // both divisible by 16, area ≤ 4194304. Every source size the manifest produces today clears
  // all four, so widening it to `null` moves no routing; a source outside those bounds would.
  fal: { sizes: null, alpha: false },
  // gpt-image-1 documents `background: transparent` and exactly three sizes.
  openai: {
    sizes: [
      [1024, 1024],
      [1024, 1536],
      [1536, 1024],
    ],
    alpha: true,
  },
};

export function backendCanProduce(backend: ImageBackendName, source: AssetSource): boolean {
  const caps = BACKEND_CAPABILITIES[backend];
  if (source.alpha && !caps.alpha) return false;
  return (
    caps.sizes === null ||
    caps.sizes.some(([width, height]) => width === source.width && height === source.height)
  );
}

/** Every backend that could render `source`. Empty means the asset has no producible path. */
export function backendsForSource(source: AssetSource): readonly ImageBackendName[] {
  return ImageBackendNameSchema.options.filter((name) => backendCanProduce(name, source));
}

/** Lower-kebab identifier. Never string-concatenated by hand: see {@link resolveAssetKey}. */
export const AssetKeySchema = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
export type AssetKey = z.infer<typeof AssetKeySchema>;

export const AssetPromptSchema = z.object({
  /** The per-asset SUBJECT block. */
  subject: z.string().min(1),
  /** The per-class framing block, appended after the subject. */
  framing: z.string().min(1),
});

/**
 * ART-BIBLE §7: `variant` ∈ `damaged` | `selected` | `night` | `alt1..n`. Matched against the
 * filename tail, so a future domain id ending in one of these words (a district `halcyon-night`)
 * would parse as subject `halcyon` + variant `night` and fail as an unresolvable subject.
 */
const VARIANT_PATTERN = '(?:damaged|selected|night|alt[1-9][0-9]*)';
const SUBJECT_PATTERN = '[a-z0-9]+(?:-[a-z0-9]+)*?';

/** `<class>-<subject>[-<variant>][@2x].<ext>` (ART-BIBLE §7). */
export const ASSET_FILE_PATTERN = new RegExp(
  `^(${ASSET_CLASSES.join('|')})-(${SUBJECT_PATTERN})(?:-(${VARIANT_PATTERN}))?(@2x)?\\.(webp|png)$`,
);

/** Version suffixes are banned: the file is versioned by git, not by its name (ART-BIBLE §7). */
const BANNED_SUFFIX_PATTERN = /-(?:v\d+|final|latest|new|old|copy|fixed)(?=[-@.]|$)/;

export const AssetSpecSchema = z.object({
  key: AssetKeySchema,
  class: AssetClassSchema,
  file: z.string().regex(ASSET_FILE_PATTERN),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  aspect: AssetAspectSchema,
  alpha: z.boolean(),
  /**
   * What the backend is asked to render. Equals the delivery spec above unless no backend can
   * produce that directly (512×512 alpha icons, 16:9 alpha planes), then it is the nearest thing
   * one *can* produce, and {@link AssetSpec.postProcess} says how to get from here to there.
   */
  source: AssetSourceSchema,
  /** The declared master→delivery steps. Empty when the master already is the delivery image. */
  postProcess: z.array(PostProcessStepSchema),
  /** Whether {@link AssetSpec.width}×{@link AssetSpec.height} is an exact size or a bound. */
  fit: AssetFitSchema,
  /**
   * ART-BIBLE §6: the fraction of the delivery that must end up transparent. Declared only where
   * the bible states a floor, and enforced by the encode step: a fore plane that fails it smothers
   * the map, and neither a text-to-image prompt nor an automatic matte can be trusted to hit it.
   */
  minTransparency: z.number().min(0).max(1).optional(),
  seed: z.number().int().nonnegative(),
  prompt: AssetPromptSchema,
  /** Reference images passed to the backend for style consistency (ART-PROMPTS §8.3). */
  styleRefs: z.array(AssetKeySchema),
  /** Per-asset backend override; absent means "whatever `FRONTLINE_ART_BACKEND` selects". */
  backend: ImageBackendNameSchema.optional(),
});
export type AssetSpec = z.infer<typeof AssetSpecSchema>;

export interface AssetClassSpec {
  width: number;
  height: number;
  aspect: AssetAspect;
  /** ART-BIBLE §6 delivery format. 9-slice frames and LUTs must stay lossless. */
  ext: 'webp' | 'png';
  /** WebP encoder quality for the delivery file; `null` for the lossless PNG classes. */
  quality: number | null;
  alpha: boolean;
  /** Class-wide {@link AssetSpec.source} override; absent means "render it at delivery size". */
  source?: AssetSource;
  /** Defaults to `crop`: the delivery is exactly `width × height`. See {@link AssetFit}. */
  fit?: AssetFit;
}

/** ART-BIBLE §6: source resolution, aspect, delivery format and default transparency per class. */
export const ASSET_CLASS_SPECS: Readonly<Record<AssetClass, AssetClassSpec>> = {
  portrait: { width: 1024, height: 1536, aspect: '3:4', ext: 'webp', quality: 90, alpha: false },
  /*
   * The officer pool: the faces of the people a crew hires (§C).
   *
   * A class of its own rather than more `portrait` keys, because the two are different objects.
   * An overseer portrait is one of thirty-four hero images a player picks from and sees at full
   * size; an officer portrait is one of a hundred and sixty-four drawn from a pool, and it appears
   * on a roster card at a couple of hundred pixels. 4:5 rather than the overseer's taller frame is
   * the shape the maintainer delivered.
   *
   * 960×1200 is the largest size satisfying three constraints at once, and it took all three to
   * find it: every master in the drop must supply a 4:5 crop at least this big without upscaling
   * (the smallest gives 1023×1278, and one of the forty-three is a different shape from the
   * rest); the ratio must be exactly 4:5; and both sides must divide by 16, which is what FLUX
   * accepts and what `1023` did not. Only multiples of 64×80 satisfy the last two, so 960×1200 is
   * the largest one under the first.
   */
  officer: { width: 960, height: 1200, aspect: '4:5', ext: 'webp', quality: 88, alpha: false },
  district: { width: 1024, height: 1024, aspect: '1:1', ext: 'webp', quality: 90, alpha: false },
  plate: { width: 2048, height: 1152, aspect: '16:9', ext: 'webp', quality: 92, alpha: false },
  // Sky is opaque, far/fore carry alpha: the manifest overrides per plane.
  plane: { width: 2048, height: 1152, aspect: '16:9', ext: 'webp', quality: 90, alpha: true },
  // A structure has to sit on the district's ground plane, so it ships with alpha, but every
  // master that has actually arrived is painted on a flat white field instead, which is what an
  // illustrator hands over and what the backends produce when asked for transparency. Declaring an
  // opaque source makes `matte` the encode step for the class rather than a per-key exception, and
  // costs a master that *does* carry alpha nothing: `matte` passes an already-keyed image straight
  // through (`HUMAN_MATTE_FLOOR`).
  building: {
    width: 1024,
    height: 1024,
    aspect: '1:1',
    ext: 'webp',
    quality: 90,
    alpha: true,
    source: { width: 1024, height: 1024, alpha: false },
    // A structure is a cutout the district *places*, not a picture that fills a box, so 1024² is a
    // ceiling rather than a shape: a long greenhouse and a narrow tower each keep their own
    // proportions and the scene sizes them. Cropping them square lost the ends of the greenhouse.
    fit: 'contain',
  },
  // A roster card, not a hero shot: half the linear resolution of an overseer portrait, because
  // twenty-seven of these render in one grid and none of them is ever shown full-bleed.
  unit: { width: 768, height: 1024, aspect: '3:4', ext: 'webp', quality: 90, alpha: false },
  /*
   * §C1: a machine, painted whole, on a card.
   *
   * Its own class rather than an override on `icon`, which was the first attempt and was wrong:
   * the icon class holds a real invariant (512² with alpha, rendered at 1024² and downscaled, one
   * backend) and a per-key exception to it is a rule that quietly stops meaning anything. A
   * vehicle is not an icon. It is a square portrait of an object with its own ground under it,
   * the same shape a district plate is, and it is drawn at card width rather than at 24 pixels.
   */
  vehicle: { width: 1024, height: 1024, aspect: '1:1', ext: 'webp', quality: 90, alpha: false },
  ui: { width: 1024, height: 1024, aspect: '1:1', ext: 'png', quality: null, alpha: true },
  // No backend does 512×512 with alpha (fal has no alpha, gpt-image-1 has no size below 1024), so
  // icons are rendered transparent at 1024² and downscaled by the encode step.
  icon: {
    width: 512,
    height: 512,
    aspect: '1:1',
    ext: 'webp',
    quality: 88,
    alpha: true,
    source: { width: 1024, height: 1024, alpha: true },
  },
  splash: { width: 2048, height: 1152, aspect: '16:9', ext: 'webp', quality: 90, alpha: false },
  lut: { width: 512, height: 512, aspect: '1:1', ext: 'png', quality: null, alpha: false },
};

/**
 * The two assets approved first and then passed to every later generation as style references
 * (ART-PROMPTS §8.2-§8.3).
 */
export const STYLE_REFERENCE_KEYS = ['district-neon-docks', 'portrait-overseer-1'] as const;

/** Generated before the references exist, so they carry none (ART-PROMPTS §8.1). */
const UNREFERENCED_KEYS: readonly AssetKey[] = [
  'plate-city',
  'plane-city-sky',
  'plane-city-far',
  'plane-city-fore',
  ...STYLE_REFERENCE_KEYS,
];

/** ART-PROMPTS §0.3: `<class-base> + index`, so any asset can be regenerated without a log. */
const SEED_BASE = {
  portrait: 110000,
  // Its own base rather than `portrait + 4 + index`, so the thirty can be re-ordered or extended
  // without moving the original four heroes' seeds, which ART-PROMPTS §1 prints.
  overseerPortrait: 111000,
  officer: 115000,
  district: 120000,
  plate: 130000,
  building: 140000,
  unit: 145000,
  ui: 150000,
  resourceIcon: 160000,
  archetypeIcon: 160010,
  kindIcon: 160020,
  locationIcon: 160030,
  vehicleIcon: 161000,
} as const;

const toKebab = (id: string): string => id.replaceAll('_', '-');
const toSnake = (subject: string): string => subject.replaceAll('-', '_');

/** Resource keys are the one camelCase domain id; asset ids are lower-kebab (ART-BIBLE §7). */
const kebabFromCamel = (id: string): string =>
  id.replace(/([a-z\d])([A-Z])/g, '$1-$2').toLowerCase();

/** The icon ids, in `RESOURCE_KEYS` order: that order fixes the seeds. */
const RESOURCE_ICON_IDS: readonly string[] = RESOURCE_KEYS.map(kebabFromCamel);

/** The delivery half of a spec: what ships, as opposed to what the backend renders. */
type Delivery = Pick<AssetSpec, 'width' | 'height' | 'alpha'>;

/**
 * The steps that turn `source` into `delivery`, **in application order**. Derived rather than
 * declared, so a manifest entry cannot claim a post-process it does not need or omit one it does.
 *
 * `matte` comes first: cutting alpha out of an already-downscaled master keys edge pixels that have
 * been blended with the background, which bakes fringing into the alpha edge and does it with a
 * quarter of the information. Matte at master resolution, then downscale with premultiplied alpha.
 */
export function postProcessFor(
  source: AssetSource,
  delivery: Delivery,
  fit: AssetFit,
): PostProcessStep[] {
  const steps: PostProcessStep[] = [];
  if (delivery.alpha && !source.alpha) steps.push('matte');
  // After the key, so there is an alpha channel to measure, and before the downscale, so the
  // bound is applied to the artwork rather than to the artwork plus its margin.
  if (fit === 'contain' && delivery.alpha) steps.push('trim');
  if (source.width !== delivery.width || source.height !== delivery.height) steps.push('downscale');
  return steps;
}

/** Pins the backend when exactly one can render `source`; otherwise `FRONTLINE_ART_BACKEND` picks. */
function soleCapableBackend(source: AssetSource): ImageBackendName | undefined {
  const capable = backendsForSource(source);
  return capable.length === 1 ? capable[0] : undefined;
}

type DraftSpec = Omit<
  AssetSpec,
  'styleRefs' | 'file' | 'width' | 'height' | 'aspect' | 'alpha' | 'source' | 'postProcess' | 'fit'
> &
  Partial<Pick<AssetSpec, 'alpha' | 'source' | 'width' | 'height' | 'aspect'>>;

function draft(spec: DraftSpec): Omit<AssetSpec, 'styleRefs'> {
  const classSpec = ASSET_CLASS_SPECS[spec.class];
  const delivery: Delivery = {
    width: spec.width ?? classSpec.width,
    height: spec.height ?? classSpec.height,
    alpha: spec.alpha ?? classSpec.alpha,
  };
  const source = spec.source ?? classSpec.source ?? delivery;
  const fit = classSpec.fit ?? 'crop';
  return {
    ...spec,
    ...delivery,
    file: `${spec.key}.${classSpec.ext}`,
    aspect: spec.aspect ?? classSpec.aspect,
    source,
    postProcess: postProcessFor(source, delivery, fit),
    fit,
    // A capability-pinned backend is not a preference: the other one physically cannot deliver.
    backend: spec.backend ?? soleCapableBackend(source),
  };
}

/** Fails loudly at import: a domain id with no prompt is a build failure (ART-BIBLE §7). */
function subjectFor(table: Readonly<Record<string, string>>, id: string, label: string): string {
  const subject = table[id];
  if (subject === undefined) throw new Error(`No ${label} art prompt for "${id}"`);
  return subject;
}

/**
 * The officer pool (§C): a hundred and sixty-four faces, all one class, all one framing.
 *
 * Ordered by `OFFICER_PORTRAIT_IDS`, which is also what `officerPortraitId` indexes into, so a face
 * added to the end of the pool cannot renumber the seeds of the ones before it.
 */
const officerDrafts = OFFICER_PORTRAIT_IDS.map((portraitId, index) =>
  draft({
    key: `officer-${portraitId}`,
    class: 'officer',
    seed: SEED_BASE.officer + index + 1,
    prompt: {
      subject: subjectFor(OFFICER_SUBJECTS, portraitId, 'officer portrait'),
      framing: FRAMING.officer,
    },
    // Not `openai`: gpt-image-1 renders exactly three sizes and 960×1200 is not one of them.
    // These arrived as a maintainer delivery anyway, so what this records is which backend *could*
    // have produced them, and only FLUX takes an arbitrary size.
    backend: 'fal',
  }),
);

/**
 * What the thirty overseer portraits actually measure: see {@link overseerPortraitDrafts}.
 *
 * One shared constant rather than thirty entries, unlike the plate deliveries further down, and for the
 * opposite reason. A plate's size is its own because controls are pinned to fractions of that
 * exact painting; these thirty are one drop of one shape, and thirty copies of the same two
 * numbers is thirty places for one of them to drift.
 */
const OVERSEER_PORTRAIT_DELIVERY = {
  width: 928,
  height: 1392,
  aspect: '3:4',
} as const satisfies Partial<AssetSpec>;

/**
 * The one hero ART-PROMPTS §1 was written for that still has a job.
 *
 * There were four, unpadded so they stayed clear of the thirty below, and no preset can ask for
 * any of them: migration `0096_overseer_faces.sql` padded every stored id and `OVERSEER_PRESETS`
 * issues `overseer-01`..`overseer-30`. Three of the four went on 2026-09-24 with their files.
 *
 * `overseer-1` stays, and it is not a face the game can draw: it is one of the two
 * `STYLE_REFERENCE_KEYS`, so `scripts/gen-art.ts` reads its delivered file off disk and passes it
 * to every later generation. Deleting it would break the art pipeline rather than tidy it.
 */
const LEGACY_OVERSEER_PORTRAIT_IDS: readonly string[] = ['overseer-1'];

const legacyPortraitDrafts = LEGACY_OVERSEER_PORTRAIT_IDS.map((portraitId, index) =>
  draft({
    key: `portrait-${portraitId}`,
    class: 'portrait',
    seed: SEED_BASE.portrait + index + 1,
    prompt: {
      subject: subjectFor(PORTRAIT_SUBJECTS, portraitId, 'portrait'),
      framing: FRAMING.portrait,
    },
    // ADR 0001 §6.6: gpt-image-1 leads on faces with specific direction.
    backend: 'openai',
  }),
);

/**
 * The overseer pool (§C): thirty faces a player may wear, and no officer ever will.
 *
 * Delivered at 928x1392 rather than the class's 1024x1536, which is why every one of them is in
 * {@link SIZE_EXCEPTIONS}. The masters are the officer drop's 4:5, and 928x1392 is the largest 2:3
 * centre-crop a 1122x1402 master supplies without upscaling that also has both sides divisible by
 * 16. The original four heroes ship at the same size for the same reason.
 *
 * `fal` rather than the heroes' `openai`: gpt-image-1 renders exactly three sizes and 928x1392 is
 * not one of them. These arrived as a maintainer delivery anyway, so what the pin records is which
 * backend *could* have produced them.
 */
const overseerPortraitDrafts = OVERSEER_PORTRAIT_IDS.map((portraitId, index) =>
  draft({
    key: `portrait-${portraitId}`,
    class: 'portrait',
    seed: SEED_BASE.overseerPortrait + index + 1,
    ...OVERSEER_PORTRAIT_DELIVERY,
    prompt: {
      subject: subjectFor(PORTRAIT_SUBJECTS, portraitId, 'portrait'),
      framing: FRAMING.portrait,
    },
    backend: 'fal',
  }),
);

const portraitDrafts = [...legacyPortraitDrafts, ...overseerPortraitDrafts];

const districtDrafts = CITY_DISTRICTS.map((district, index) =>
  draft({
    key: `district-${district.id}`,
    class: 'district',
    seed: SEED_BASE.district + index + 1,
    prompt: {
      subject: subjectFor(DISTRICT_SUBJECTS, district.id, 'district'),
      framing: FRAMING.district,
    },
  }),
);

/**
 * The far and fore planes ship transparent, but nothing renders 16:9 with alpha: gpt-image-1 has
 * no 16:9 size at all and FLUX.2 has no alpha. ART-BIBLE §6 also wants the fore plane ≥55%
 * transparent, which no text-to-image parameter delivers, so the cut was always a post-process.
 */
const OPAQUE_PLANE_SOURCE: AssetSource = { width: 2048, height: 1152, alpha: false };

/**
 * The district plate ships at the size it was painted, not at the plate class's 2048×1152.
 *
 * Every other plate is a backdrop that a layout crops to taste, so one class size is right for
 * them. This one is a *map*: eleven building sites are positioned against features in the painting,
 * and a crop or an upscale moves the ground out from under all eleven at once. The class size would
 * have forced exactly that, so the key overrides it and the district scene takes its aspect from
 * here.
 */
const DISTRICT_PLATE_DELIVERY = {
  width: 3780,
  height: 1800,
  aspect: '21:10',
} as const satisfies Partial<AssetSpec>;

/**
 * The Bar's room, at the size it was painted, and for the same reason as the district's ground.
 *
 * It is a *place with a seat in it*: the empty stool in the middle of the frame is where the Sit
 * Down control is positioned, in fractions of this image. A crop moves the stool out from under the
 * control, and the class's 2048 width would have rejected a 1264px master by name rather than
 * cropping it.
 *
 * 1926×817 is the delivered master's own size, and it is **deliberately not** the 3780×1800 the
 * other two rooms are on. Written down here rather than upscaled to match them, because the
 * encoder's whole job is refusing to invent detail: naming a bigger delivery would produce a
 * bigger file carrying exactly this much picture. What it costs is sharpness above a 1926px
 * frame, which is a maximised window on a 1080p screen. A re-export at 3780×1604, the same shape,
 * would put this room back on the other two's footing.
 */
const BAR_PLATE_DELIVERY = {
  width: 1926,
  height: 817,
  aspect: '2.36:1',
} as const satisfies Partial<AssetSpec>;

/**
 * The keys allowed to differ from their class's §6 size, and what they must be instead.
 *
 * A table rather than a skip: an asset off its class size is still checked, just against a number
 * written down here. Adding a key is the deliberate act: a second asset drifting off the class
 * table without an entry still fails {@link validateAssetSpec}.
 */
/**
 * The city, as the maintainer painted it: an aerial of the whole sprawl at night, which is the screen
 * `/game` opens on.
 *
 * 21:10 rather than the class's 16:9, because that is the shape this screen actually has. Take the
 * standing bar and the scenery switcher off a browser window and what is left runs between 1.92 and
 * 2.54 wide-to-tall; 2.1 sits in the middle of that, so the painting fills an ordinary desktop frame
 * with nothing cropped off it. The first delivery was 1.77 and was being stretched a tenth and
 * cropped on every viewport in the matrix at once.
 *
 * 3780 wide because the picture is drawn at the frame's own width: that is sharp at 1x out to a
 * 3780px window, and at 2x out to 1890px, which is a maximised browser on a 1920 retina screen.
 * The old 1667 was being upscaled 1.9x there, which is what "the images look downgraded" was.
 */
const CITY_PLATE_DELIVERY = {
  width: 3780,
  height: 1800,
  aspect: '21:10',
} as const satisfies Partial<AssetSpec>;

/**
 * The Steelbelt, redelivered at the shape the screen actually is.
 *
 * Same reasoning as {@link DISTRICT_PLATE_DELIVERY} one class up: this is a *map*. Seven location
 * plates are positioned against features in the picture, in fractions of the picture, so a crop or
 * an upscale slides all seven off the buildings they name.
 *
 * Three deliveries. The first was 1672x941 at 16:9 and was letterboxed in a band that runs about
 * 2.1 wide-to-tall. The second was 1584x672 at 2.36:1, the Bar plate's shape, and the smallest
 * master of the four plates: every district screen wider than 1584px upscaled it. This one is the
 * same painting exported at 3780x1800, the 21:10 the Docks and the city are on and at the same
 * width, so all three contested screens are sharp at 1x out to a 3780px window and at 2x to 1890.
 * The seven marks in `features/city/marks.ts` were re-read off the board's labelled copy of this
 * export and agree with the previous ones to within half a percent: same composition, more pixels.
 */
const STEELBELT_PLATE_DELIVERY = {
  width: 3780,
  height: 1800,
  aspect: '21:10',
} as const satisfies Partial<AssetSpec>;

/**
 * The Neon Docks, redelivered at the shape the screen actually is.
 *
 * The first delivery was 1672x941, and the district screen draws a plate full-bleed between the
 * standing bar and the nav: that band runs about 2.1 wide-to-tall on an ordinary desktop, so a
 * 16:9 painting was being letterboxed or cropped at every width. 3780x1800 is the same 21:10 the
 * city and the home district are on, and at the same width, so all three are sharp at 1x out to a
 * 3780px window and none of them is the odd one out.
 *
 * The Steelbelt has since been redelivered at this same shape ({@link STEELBELT_PLATE_DELIVERY}).
 * They stay separate entries rather than one shared constant even so: a size table that quietly
 * averages two deliveries is how a plate ends up stretched the next time one of them moves.
 */
const NEON_DOCKS_PLATE_DELIVERY = {
  width: 3780,
  height: 1800,
  aspect: '21:10',
} as const satisfies Partial<AssetSpec>;

/**
 * Chrome Row, the third contested district, delivered at 3780x1800 from the start.
 *
 * The same shape and width as the Docks and the Steelbelt, so the three contested screens are one
 * class of picture. Its own entry for the reason the two above give: eight signs and a gate are
 * fractions of this exact image, and a shared constant is how one plate ends up stretched when
 * another is redelivered.
 */
const CHROME_ROW_PLATE_DELIVERY = {
  width: 3780,
  height: 1800,
  aspect: '21:10',
} as const satisfies Partial<AssetSpec>;

/**
 * The Undergrid, the fourth contested district, delivered at 3780x1800 with a labelled copy
 * (maintainer, 2026-09-11). Its own entry for the reason the three above give: seven signs and a gate
 * are fractions of this exact image (`features/city/marks.ts`).
 */
const UNDERGRID_PLATE_DELIVERY = {
  width: 3780,
  height: 1800,
  aspect: '21:10',
} as const satisfies Partial<AssetSpec>;

/**
 * The Annexes, the fifth contested district, delivered at 1817x866 (maintainer, 2026-09-11).
 *
 * The odd one out of the five, and the number here is the measurement rather than the promise. The
 * file arrived named `annexes-3780x1800-portrait.png` and measures 1817x866, which is 2.098
 * wide-to-tall: the same 21:10 shape as the other four to within a pixel, at less than half the
 * width. Recorded at what it is because the encoder's job is refusing to invent detail. Naming
 * 3780x1800 here would have produced a file twice the size carrying exactly this much picture, and
 * the audit trail would then say the maintainer delivered something they did not.
 *
 * What it costs is sharpness above an 1817px frame, which is a maximised window on a 1080p screen.
 * A re-export of the same painting at 3780x1800 drops straight in here and nothing else moves.
 */
const ANNEXES_PLATE_DELIVERY = {
  width: 1817,
  height: 866,
  aspect: '21:10',
} as const satisfies Partial<AssetSpec>;

/**
 * Glasshouse Fields, the sixth contested district, delivered at 3780x1800 with a labelled copy
 * (maintainer, 2026-09-15). Measured rather than taken from the file name, after the Annexes
 * arrived named 3780x1800 and measuring 1817x866. Its own entry for the reason the others give:
 * seven signs and a gate are fractions of this exact image (`features/city/marks.ts`).
 */
/**
 * The CCS, delivered at 1817x866 like the Annexes (maintainer, 2026-09-20): the portrait arrived
 * at that size and is the sharpest copy there is, so it ships as it came rather than upscaled.
 */
const CCS_PLATE_DELIVERY = {
  width: 1817,
  height: 866,
  aspect: '21:10',
} as const satisfies Partial<AssetSpec>;

const GLASSHOUSE_PLATE_DELIVERY = {
  width: 3780,
  height: 1800,
  aspect: '21:10',
} as const satisfies Partial<AssetSpec>;

/**
 * The Blacksite, the seventh contested district, delivered at 3780x1800 (maintainer, 2026-09-15),
 * measured the same way. No labelled copy came with it; the eight signs and the gate in
 * `features/city/marks.ts` are placed by eye against a twentieth grid, as Chrome Row's were.
 */
const BLACKSITE_PLATE_DELIVERY = {
  width: 3780,
  height: 1800,
  aspect: '21:10',
} as const satisfies Partial<AssetSpec>;

/**
 * The faction's back room, delivered at 3780x1800.
 *
 * The same shape as the contested plates, which is the shape of the band between the two bars,
 * so the room is drawn whole at every width with nothing cut off. Its own entry because five seats
 * are fractions of this exact image (`features/faction/seats.ts`).
 */
const FACTION_ROOM_PLATE_DELIVERY = {
  width: 3780,
  height: 1800,
  aspect: '21:10',
} as const satisfies Partial<AssetSpec>;

/**
 * Coldwater Halt, the first painted district in Terminus, delivered at 3780x1800 (maintainer,
 * 2026-09-24) and measured rather than read off the file name. Its own entry for the reason the
 * eight above it give: seven signs and a gate are fractions of this exact image
 * (`features/city/marks.ts`).
 */
const COLDWATER_PLATE_DELIVERY = {
  width: 3780,
  height: 1800,
  aspect: '21:10',
} as const satisfies Partial<AssetSpec>;

/**
 * Terminus, the whole city from above, delivered at 3780x1800 (maintainer, 2026-09-24).
 *
 * The second city's answer to {@link CITY_PLATE_DELIVERY}, and load-bearing the same way: twelve
 * district tags are positioned as fractions of this exact painting, so a crop or a re-export at
 * another shape slides all twelve off the ground they name. Kept separate from Ashfall's constant
 * even though the numbers agree, because the two are different paintings and either can be
 * redelivered without the other.
 */
const TERMINUS_CITY_PLATE_DELIVERY = {
  width: 3780,
  height: 1800,
  aspect: '21:10',
} as const satisfies Partial<AssetSpec>;

/**
 * Arca, the whole city from above, delivered at 3780x1800 (maintainer, 2026-10-07).
 *
 * The third city's answer to the two above, and load-bearing the same way: twelve district tags
 * are fractions of this exact painting. Its own constant for the reason Terminus has one: three
 * paintings, any of which can be redelivered without the others.
 */
const ARCA_CITY_PLATE_DELIVERY = {
  width: 3780,
  height: 1800,
  aspect: '21:10',
} as const satisfies Partial<AssetSpec>;

/**
 * Ironmouth, the second painted district in Terminus, delivered at 3780x1800 (maintainer,
 * 2026-09-24) and measured rather than read off the file name. Its own entry for the reason the
 * ten above it give: seven signs and a gate are fractions of this exact image
 * (`features/city/marks.ts`).
 */
const IRONMOUTH_PLATE_DELIVERY = {
  width: 3780,
  height: 1800,
  aspect: '21:10',
} as const satisfies Partial<AssetSpec>;

/**
 * The Marshalling Yards and Bonded Row, Terminus's third and fourth painted districts, both
 * delivered at 3780x1800 (maintainer, 2026-09-25) and measured rather than read off the file name.
 * Their own entries for the reason every plate above them has one: seven signs on the one and
 * eight on the other are fractions of these exact images (`features/city/marks.ts`), so a re-export
 * at another shape slides every sign off the thing it names.
 */
const MARSHALLING_PLATE_DELIVERY = {
  width: 3780,
  height: 1800,
  aspect: '21:10',
} as const satisfies Partial<AssetSpec>;

const BONDED_PLATE_DELIVERY = {
  width: 3780,
  height: 1800,
  aspect: '21:10',
} as const satisfies Partial<AssetSpec>;

/**
 * Telemetry Hill, the Viaduct, the Last Platform and the Blockhouse, the four Combine districts
 * of Terminus, delivered together at 3780x1800 (maintainer, 2026-09-29) and measured rather than
 * read off the file names. One entry for the four, because they are one delivery at one shape;
 * the reason it exists is the one written above: thirty-one signs and three gates stand on these
 * exact images (`features/city/marks.ts`).
 */
const TERMINUS_UPPER_PLATE_DELIVERY = {
  width: 3780,
  height: 1800,
  aspect: '21:10',
} as const satisfies Partial<AssetSpec>;

/**
 * Candlemarket and Gravefields, Arca's first two painted districts, delivered together at
 * 3780x1800 (maintainer, 2026-10-19) and measured rather than read off the file names. One entry
 * for the two, as the four Combine districts of Terminus share one: seven signs and a gate on the
 * one, six and a gate on the other, are fractions of these exact images (`features/city/marks.ts`).
 */
const ARCA_LOWER_PLATE_DELIVERY = {
  width: 3780,
  height: 1800,
  aspect: '21:10',
} as const satisfies Partial<AssetSpec>;

const SIZE_EXCEPTIONS: Readonly<
  Partial<Record<AssetKey, Pick<AssetSpec, 'width' | 'height' | 'aspect'>>>
> = {
  ...Object.fromEntries(
    OVERSEER_PORTRAIT_IDS.map((portraitId) => [
      `portrait-${portraitId}`,
      OVERSEER_PORTRAIT_DELIVERY,
    ]),
  ),
  'plate-district': DISTRICT_PLATE_DELIVERY,
  'plate-bar': BAR_PLATE_DELIVERY,
  'plate-city': CITY_PLATE_DELIVERY,
  'plate-district-neon-docks': NEON_DOCKS_PLATE_DELIVERY,
  'plate-district-steelbelt': STEELBELT_PLATE_DELIVERY,
  'plate-district-chrome-row': CHROME_ROW_PLATE_DELIVERY,
  'plate-faction-room': FACTION_ROOM_PLATE_DELIVERY,
  'plate-district-undergrid': UNDERGRID_PLATE_DELIVERY,
  'plate-district-annexes': ANNEXES_PLATE_DELIVERY,
  'plate-district-glasshouse-fields': GLASSHOUSE_PLATE_DELIVERY,
  'plate-district-blacksite': BLACKSITE_PLATE_DELIVERY,
  'plate-district-ccs': CCS_PLATE_DELIVERY,
  'plate-district-coldwater-halt': COLDWATER_PLATE_DELIVERY,
  'plate-city-terminus': TERMINUS_CITY_PLATE_DELIVERY,
  'plate-city-arca': ARCA_CITY_PLATE_DELIVERY,
  'plate-district-ironmouth': IRONMOUTH_PLATE_DELIVERY,
  'plate-district-marshalling-yards': MARSHALLING_PLATE_DELIVERY,
  'plate-district-bonded-row': BONDED_PLATE_DELIVERY,
  'plate-district-telemetry-hill': TERMINUS_UPPER_PLATE_DELIVERY,
  'plate-district-viaduct': TERMINUS_UPPER_PLATE_DELIVERY,
  'plate-district-last-platform': TERMINUS_UPPER_PLATE_DELIVERY,
  'plate-district-blockhouse': TERMINUS_UPPER_PLATE_DELIVERY,
  'plate-district-candlemarket': ARCA_LOWER_PLATE_DELIVERY,
  'plate-district-gravefields': ARCA_LOWER_PLATE_DELIVERY,
};

/**
 * Is this asset delivered at the size it was painted, rather than at its class's §6 size?
 *
 * One question, asked of the table above rather than inferred from the numbers. The order sheet
 * needs it: an asset in this set must never be listed under "only if your download measures at
 * least 2048×1152", because there is nothing to download. It is already here, at a size chosen
 * because things are positioned on it, and asking for a bigger render is asking the board to
 * repaint a picture the client has already pinned controls to.
 *
 * The sheet used to answer it by reading `spec.aspect !== '16:9'`, which got the right answer for
 * the first three by accident: they happen to be 21:10 and 2.36:1. The two contested-district
 * plates were then 16:9 *and* delivered at their painted 1672×941, and they went straight into the
 * repaint pile. Both have since been repainted, but the lesson is the table, not the sizes.
 */
export function deliveredAtPaintedSize(key: AssetKey): boolean {
  return key in SIZE_EXCEPTIONS;
}

/** ART-BIBLE §6: "the fore plane must be ≥55% transparent or it smothers the map". */
const FORE_PLANE_MIN_TRANSPARENCY = 0.55;

/**
 * ART-BIBLE §6: "far plane ≥30% or it hides the sky". Its prompt paints the top forty percent of
 * the canvas fully transparent, so the floor sits under that ask: enough slack for a skyline drawn
 * high in frame, still far above a matte that only cut a sliver and left the sky plane covered.
 */
const FAR_PLANE_MIN_TRANSPARENCY = 0.3;

const plateDrafts = (
  [
    ['plate-city', 'plate'],
    ['plane-city-sky', 'plane'],
    ['plane-city-far', 'plane'],
    ['plane-city-fore', 'plane'],
    ['splash-auth', 'splash'],
    // Appended rather than filed beside `plate-city`: the seed is the index, so inserting one in
    // the middle would re-roll every plate after it.
    ['plate-district', 'plate'],
    ['plate-bar', 'plate'],
    // Appended for the same reason the two above it were: the seed is the index.
    ['plate-district-neon-docks', 'plate'],
    ['plate-district-steelbelt', 'plate'],
    ['plate-district-chrome-row', 'plate'],
    ['plate-faction-room', 'plate'],
    // Appended after the faction room rather than beside the other districts: the seed is the index.
    ['plate-district-undergrid', 'plate'],
    ['plate-district-annexes', 'plate'],
    // Appended, again: the seed is the index.
    ['plate-district-glasshouse-fields', 'plate'],
    ['plate-district-blacksite', 'plate'],
    // The CCS, appended last (2026-09-20): the seed is the index.
    ['plate-district-ccs', 'plate'],
    // Terminus arrives (2026-09-24): the second city's first painted district, then the city
    // itself. Appended for the reason written down three times above, the seed is the index.
    ['plate-district-coldwater-halt', 'plate'],
    ['plate-city-terminus', 'plate'],
    // Ironmouth, the city's second painted district. Appended, for the fourth time: the seed is
    // the index.
    ['plate-district-ironmouth', 'plate'],
    // The Yards and the Bond (2026-09-25), the city's third and fourth. Appended, for the fifth
    // time: the seed is the index, so a plate filed beside its neighbours re-rolls every plate
    // after it.
    ['plate-district-marshalling-yards', 'plate'],
    ['plate-district-bonded-row', 'plate'],
    // The four Combine districts of Terminus (2026-09-29). Appended, for the sixth time: the
    // seed is the index.
    ['plate-district-telemetry-hill', 'plate'],
    ['plate-district-viaduct', 'plate'],
    ['plate-district-last-platform', 'plate'],
    ['plate-district-blockhouse', 'plate'],
    // Arca whole (2026-10-07), the third city's map. Appended, for the seventh time: the seed is
    // the index.
    ['plate-city-arca', 'plate'],
    // Candlemarket and Gravefields (2026-10-19), Arca's first two painted districts. Appended,
    // for the eighth time: the seed is the index.
    ['plate-district-candlemarket', 'plate'],
    ['plate-district-gravefields', 'plate'],
  ] as const
).map(([key, assetClass], index) =>
  draft({
    key,
    class: assetClass,
    seed: SEED_BASE.plate + index + 1,
    prompt: { subject: PLATE_SUBJECTS[key], framing: FRAMING.plate },
    // The sky plane sits behind everything and needs no transparency (ART-BIBLE §6).
    ...(key === 'plane-city-sky' ? { alpha: false } : {}),
    ...(key === 'plane-city-far' || key === 'plane-city-fore'
      ? { source: OPAQUE_PLANE_SOURCE }
      : {}),
    ...(key === 'plane-city-far' ? { minTransparency: FAR_PLANE_MIN_TRANSPARENCY } : {}),
    ...(key === 'plane-city-fore' ? { minTransparency: FORE_PLANE_MIN_TRANSPARENCY } : {}),
    ...(key === 'plate-district' ? DISTRICT_PLATE_DELIVERY : {}),
    ...(key === 'plate-bar' ? BAR_PLATE_DELIVERY : {}),
    ...(key === 'plate-city' ? CITY_PLATE_DELIVERY : {}),
    ...(key === 'plate-district-neon-docks' ? NEON_DOCKS_PLATE_DELIVERY : {}),
    ...(key === 'plate-district-steelbelt' ? STEELBELT_PLATE_DELIVERY : {}),
    ...(key === 'plate-district-chrome-row' ? CHROME_ROW_PLATE_DELIVERY : {}),
    ...(key === 'plate-faction-room' ? FACTION_ROOM_PLATE_DELIVERY : {}),
    ...(key === 'plate-district-undergrid' ? UNDERGRID_PLATE_DELIVERY : {}),
    ...(key === 'plate-district-annexes' ? ANNEXES_PLATE_DELIVERY : {}),
    ...(key === 'plate-district-glasshouse-fields' ? GLASSHOUSE_PLATE_DELIVERY : {}),
    ...(key === 'plate-district-blacksite' ? BLACKSITE_PLATE_DELIVERY : {}),
    ...(key === 'plate-district-ccs' ? CCS_PLATE_DELIVERY : {}),
    ...(key === 'plate-district-coldwater-halt' ? COLDWATER_PLATE_DELIVERY : {}),
    ...(key === 'plate-city-terminus' ? TERMINUS_CITY_PLATE_DELIVERY : {}),
    ...(key === 'plate-city-arca' ? ARCA_CITY_PLATE_DELIVERY : {}),
    ...(key === 'plate-district-ironmouth' ? IRONMOUTH_PLATE_DELIVERY : {}),
    ...(key === 'plate-district-marshalling-yards' ? MARSHALLING_PLATE_DELIVERY : {}),
    ...(key === 'plate-district-bonded-row' ? BONDED_PLATE_DELIVERY : {}),
    ...(key === 'plate-district-telemetry-hill' ? TERMINUS_UPPER_PLATE_DELIVERY : {}),
    ...(key === 'plate-district-viaduct' ? TERMINUS_UPPER_PLATE_DELIVERY : {}),
    ...(key === 'plate-district-last-platform' ? TERMINUS_UPPER_PLATE_DELIVERY : {}),
    ...(key === 'plate-district-blockhouse' ? TERMINUS_UPPER_PLATE_DELIVERY : {}),
    ...(key === 'plate-district-candlemarket' ? ARCA_LOWER_PLATE_DELIVERY : {}),
    ...(key === 'plate-district-gravefields' ? ARCA_LOWER_PLATE_DELIVERY : {}),
  }),
);

/*
 * There were eleven `building-<kind>` masters here, one per structure, and they went on
 * 2026-09-24 with their files.
 *
 * They were separate drawings of each building, made for the previous district plate, and against
 * the delivered painting they read as the wrong building, which is what they were reported as.
 * What draws a structure now is `buildingPortraitUrl` in the client: a cut-out of the district
 * painting itself, made by `scripts/building-portraits.ts` from the same traced outline the map
 * hit-tests, so the picture in the window *is* the building the player clicked. That path resolves
 * by filename and never touches this manifest, which is why the masters had no reader at all: no
 * production code ever built a `{ type: 'building' }` ref.
 *
 * The `building` asset class stays in `ASSET_CLASSES` and `CLASS_SPECS`: it is the shape a
 * structure master would be drawn at, and nothing is served by forgetting it.
 */

const unitDrafts = UNIT_CATALOG.map((unit, index) =>
  draft({
    key: `unit-${toKebab(unit.id)}`,
    class: 'unit',
    seed: SEED_BASE.unit + index + 1,
    prompt: { subject: subjectFor(UNIT_SUBJECTS, unit.id, 'unit'), framing: FRAMING.unit },
  }),
);

const uiDrafts = (Object.keys(UI_SUBJECTS) as (keyof typeof UI_SUBJECTS)[]).map((key, index) =>
  draft({
    key,
    class: 'ui',
    seed: SEED_BASE.ui + index + 1,
    prompt: { subject: UI_SUBJECTS[key], framing: FRAMING.ui },
  }),
);

const iconDrafts = [
  ...RESOURCE_KEYS.map((resource, index) =>
    draft({
      key: `icon-${kebabFromCamel(resource)}`,
      class: 'icon',
      seed: SEED_BASE.resourceIcon + index + 1,
      prompt: { subject: RESOURCE_ICON_SUBJECTS[resource], framing: FRAMING.icon },
    }),
  ),
  ...OVERSEER_ARCHETYPES.map((archetype, index) =>
    draft({
      key: `icon-archetype-${archetype}`,
      class: 'icon',
      seed: SEED_BASE.archetypeIcon + index + 1,
      prompt: { subject: ARCHETYPE_ICON_SUBJECTS[archetype], framing: FRAMING.icon },
    }),
  ),
  ...DISTRICT_KINDS.map((kind, index) =>
    draft({
      key: `icon-kind-${toKebab(kind)}`,
      class: 'icon',
      seed: SEED_BASE.kindIcon + index + 1,
      prompt: { subject: DISTRICT_KIND_ICON_SUBJECTS[kind], framing: FRAMING.icon },
    }),
  ),
  // §A4: one marker per icon rather than one per location (`Location.icon`). The locations on the
  // map share these: two substations should look like two substations.
  ...LOCATION_ICONS.map((icon, index) =>
    draft({
      key: `icon-location-${toKebab(icon)}`,
      class: 'icon',
      seed: SEED_BASE.locationIcon + index + 1,
      prompt: { subject: LOCATION_ICON_SUBJECTS[icon], framing: FRAMING.icon },
    }),
  ),
  // §C1: one per machine the Garage builds, so a delivered file overrides the interim block with
  // no TypeScript edit. Appended after the location icons, whose seeds are unaffected by it.
  /*
   * §C1: one per machine the Garage builds.
   *
   * `alpha: false`, which is the whole difference from the icons above it. These were drafted as
   * icons: keyed to transparency and framed to read at 24 pixels. What the board actually paints
   * for a machine is a *portrait*, a whole square picture with its own ground under it, and the
   * Garage draws it as one. Pushing that through the icon path would have asked the matte to key
   * a hand-painted wall out from behind a bike, which is the case `keyBackground` is documented to
   * refuse rather than guess at.
   *
   * Still 1:1 and still 1024, so the only thing that changed is that the picture keeps its
   * background.
   */
  ...VEHICLE_IDS.map((id, index) =>
    draft({
      key: `vehicle-${toKebab(id)}`,
      class: 'vehicle',
      seed: SEED_BASE.vehicleIcon + index + 1,
      prompt: { subject: VEHICLE_ICON_SUBJECTS[id], framing: FRAMING.vehicle },
    }),
  ),
];

/** Every asset the MVP needs, in ART-PROMPTS §1-§7 order. */
export const ART_MANIFEST: readonly AssetSpec[] = [
  ...portraitDrafts,
  ...officerDrafts,
  ...districtDrafts,
  ...plateDrafts,
  ...unitDrafts,
  ...uiDrafts,
  ...iconDrafts,
].map((spec) => ({
  ...spec,
  styleRefs: UNREFERENCED_KEYS.includes(spec.key) ? [] : [...STYLE_REFERENCE_KEYS],
}));

const ASSET_BY_KEY: ReadonlyMap<AssetKey, AssetSpec> = new Map(
  ART_MANIFEST.map((spec) => [spec.key, spec]),
);

export function findAssetSpec(key: AssetKey): AssetSpec | undefined {
  return ASSET_BY_KEY.get(key);
}

/**
 * A room plate's shape, `width / height`, from the one place its size is written down.
 *
 * The screens that paint a plate full-bleed position their controls in fractions of the *painting*,
 * so each of them needs the painting's aspect to size the box those fractions are measured in. They
 * used to carry it as a literal (`3780 / 1800`) beside the marks, which made a plate re-delivered
 * at a new shape a two-file change with no gate on the second file: the picture would be drawn
 * correctly and every control on it would slide off whatever it was standing on, by an amount that
 * varies with the window.
 */
export function plateAspect(plate: string): number {
  const spec = findAssetSpec(`plate-${plate}`);
  if (spec === undefined) throw new Error(`No plate named "${plate}" in the art manifest`);
  return spec.width / spec.height;
}

/** A domain object addressed by art. Keeps callers out of the business of building keys. */
export type AssetRef =
  | { type: 'portrait'; portraitId: string }
  | { type: 'officer'; portraitId: string }
  | { type: 'district'; districtId: string }
  | { type: 'unit'; unitId: string }
  | { type: 'plate'; plate: string }
  | { type: 'resource-icon'; resource: ResourceKey }
  | { type: 'archetype-icon'; archetype: OverseerArchetype }
  | { type: 'district-kind-icon'; districtKind: DistrictKind }
  /** §C1: a machine the Garage builds. Interim block until the board delivers the file. */
  | { type: 'vehicle-icon'; vehicleId: string };

function assetKeyFor(ref: AssetRef): AssetKey {
  switch (ref.type) {
    case 'portrait':
      return `portrait-${ref.portraitId}`;
    case 'officer':
      return `officer-${ref.portraitId}`;
    case 'district':
      return `district-${ref.districtId}`;
    case 'unit':
      return `unit-${toKebab(ref.unitId)}`;
    case 'plate':
      return `plate-${toKebab(ref.plate)}`;
    case 'resource-icon':
      return `icon-${kebabFromCamel(ref.resource)}`;
    case 'archetype-icon':
      return `icon-archetype-${ref.archetype}`;
    case 'district-kind-icon':
      return `icon-kind-${toKebab(ref.districtKind)}`;
    case 'vehicle-icon':
      return `vehicle-${toKebab(ref.vehicleId)}`;
  }
}

/**
 * The only supported way to turn a domain id into an `AssetKey`. Throws when the id has no
 * manifest entry: an unresolvable subject is a build failure, not a warning (ART-BIBLE §7).
 */
export function resolveAssetKey(ref: AssetRef): AssetKey {
  const key = tryResolveAssetKey(ref);
  if (key === undefined) {
    throw new Error(`No manifest entry for asset key "${assetKeyFor(ref)}" (${ref.type})`);
  }
  return key;
}

/**
 * The same resolution for ids that arrive at runtime rather than from a domain constant: a
 * `portraitId` or `districtId` off the wire is only `z.string()`, so a view asking it for art
 * must be able to get "no such asset" back instead of a thrown render.
 */
export function tryResolveAssetKey(ref: AssetRef): AssetKey | undefined {
  const key = assetKeyFor(ref);
  return ASSET_BY_KEY.has(key) ? key : undefined;
}

export interface ParsedAssetFile {
  class: AssetClass;
  subject: string;
  variant: string | undefined;
  retina: boolean;
  ext: string;
}

/** Parses the ART-BIBLE §7 grammar. Returns `null` for any name that violates it. */
export function parseAssetFileName(file: string): ParsedAssetFile | null {
  const match = ASSET_FILE_PATTERN.exec(file);
  if (!match) return null;
  const [, assetClass, subject, variant, retina, ext] = match;
  if (assetClass === undefined || subject === undefined || ext === undefined) return null;
  if (BANNED_SUFFIX_PATTERN.test(`-${subject}`)) return null;
  return {
    class: assetClass as AssetClass,
    subject,
    variant,
    retina: retina !== undefined,
    ext,
  };
}

/**
 * ART-BIBLE §7: for classes that carry a domain id, the subject must match `@frontline/shared`
 * exactly. Classes with no domain counterpart (plates, planes, UI, splash, LUT) always resolve.
 */
export function subjectResolvesToDomainId(assetClass: AssetClass, subject: string): boolean {
  switch (assetClass) {
    case 'portrait':
      return (
        OVERSEER_PORTRAIT_IDS.includes(subject) || LEGACY_OVERSEER_PORTRAIT_IDS.includes(subject)
      );
    case 'officer':
      return OFFICER_PORTRAIT_IDS.includes(subject);
    case 'district':
      return CITY_DISTRICTS.some((district) => district.id === subject);
    case 'unit':
      return UNIT_IDS.includes(toSnake(subject));
    case 'icon':
      return iconSubjectResolves(subject);
    default:
      return true;
  }
}

function iconSubjectResolves(subject: string): boolean {
  const archetype = stripPrefix(subject, 'archetype-');
  if (archetype !== null) return (OVERSEER_ARCHETYPES as readonly string[]).includes(archetype);

  const districtKind = stripPrefix(subject, 'kind-');
  if (districtKind !== null) {
    return (DISTRICT_KINDS as readonly string[]).includes(toSnake(districtKind));
  }

  const locationIcon = stripPrefix(subject, 'location-');
  if (locationIcon !== null) {
    return (LOCATION_ICONS as readonly string[]).includes(toSnake(locationIcon));
  }

  const vehicle = stripPrefix(subject, 'vehicle-');
  if (vehicle !== null) return (VEHICLE_IDS as readonly string[]).includes(toSnake(vehicle));

  return RESOURCE_ICON_IDS.includes(subject);
}

function stripPrefix(value: string, prefix: string): string | null {
  return value.startsWith(prefix) ? value.slice(prefix.length) : null;
}

/**
 * Every ART-BIBLE §6/§7 violation in `spec`. Empty means the entry is shippable. Used by both the
 * manifest test and `scripts/gen-art.ts --dry-run`, so the two can never disagree.
 */
export function validateAssetSpec(spec: AssetSpec): string[] {
  const problems: string[] = [];
  const classSpec = ASSET_CLASS_SPECS[spec.class];

  const parsed = parseAssetFileName(spec.file);
  if (!parsed) {
    problems.push(`file "${spec.file}" does not match the ART-BIBLE §7 naming grammar`);
  } else {
    if (parsed.class !== spec.class) {
      problems.push(
        `file "${spec.file}" declares class "${parsed.class}", spec says "${spec.class}"`,
      );
    }
    if (!subjectResolvesToDomainId(parsed.class, parsed.subject)) {
      problems.push(
        `subject "${parsed.subject}" of "${spec.file}" resolves to no ${parsed.class} id`,
      );
    }
    if (parsed.ext !== classSpec.ext) {
      problems.push(`file "${spec.file}" must be delivered as .${classSpec.ext}`);
    }
    if (spec.file !== `${spec.key}.${parsed.ext}`) {
      problems.push(`file "${spec.file}" does not match key "${spec.key}"`);
    }
  }

  const required = SIZE_EXCEPTIONS[spec.key] ?? classSpec;
  if (spec.width !== required.width || spec.height !== required.height) {
    problems.push(
      `${spec.key} is ${spec.width}×${spec.height}, ART-BIBLE §6 requires ${required.width}×${required.height}`,
    );
  }
  if (spec.aspect !== required.aspect) {
    problems.push(
      `${spec.key} declares aspect ${spec.aspect}, ART-BIBLE §6 requires ${required.aspect}`,
    );
  }
  problems.push(...sourceProblems(spec));

  for (const ref of spec.styleRefs) {
    if (!ASSET_BY_KEY.has(ref)) problems.push(`${spec.key} references unknown style ref "${ref}"`);
    if (ref === spec.key) problems.push(`${spec.key} references itself as a style ref`);
  }

  return problems;
}

/**
 * Everything that must hold between what a backend renders and what ships. The last check is the
 * one that matters most: an asset no backend can render is not a manifest entry, it is a plan to
 * discover the gap at the paywall.
 */
function sourceProblems(spec: AssetSpec): string[] {
  const problems: string[] = [];
  const { source } = spec;
  const delivery: Delivery = { width: spec.width, height: spec.height, alpha: spec.alpha };

  if (source.width < spec.width || source.height < spec.height) {
    problems.push(
      `${spec.key} renders at ${source.width}×${source.height}, smaller than its ${spec.width}×${spec.height} delivery: upscaling invents detail`,
    );
  }
  if (source.width * spec.height !== source.height * spec.width) {
    problems.push(
      `${spec.key} renders at ${source.width}×${source.height}, a different aspect than its ${spec.width}×${spec.height} delivery`,
    );
  }
  if (source.alpha && !spec.alpha) {
    problems.push(`${spec.key} renders with alpha but ships opaque: render it opaque instead`);
  }

  const expected = postProcessFor(source, delivery, spec.fit);
  if (spec.postProcess.join() !== expected.join()) {
    problems.push(
      `${spec.key} declares postProcess [${spec.postProcess.join(', ')}], its source implies [${expected.join(', ')}]`,
    );
  }

  const capable = backendsForSource(source);
  if (capable.length === 0) {
    problems.push(
      `${spec.key} has no producible backend path: nothing renders ${source.width}×${source.height}${source.alpha ? ' with alpha' : ''}`,
    );
  } else if (spec.backend !== undefined && !capable.includes(spec.backend)) {
    problems.push(
      `${spec.key} is pinned to "${spec.backend}", which cannot render ${source.width}×${source.height}${source.alpha ? ' with alpha' : ''}`,
    );
  }

  return problems;
}
