// Types for sites.mjs (site addresses, issue #29).

export type ModelMode = 'normal' | 'scientific';
export type SiteId = 'public' | 'science';

export interface Site {
  id: SiteId;
  name: string;
  /** Path on this domain ('/science/') or an absolute address on another domain. */
  url: string;
  /** Model mode the site opens the Solar System in. */
  mode: ModelMode;
  workspacePackage: string;
}

export interface GalleryItem {
  id: string;
  title: string;
  file: string;
  description: string;
}

export declare const APP_ORIGIN: string;
export declare const SITES: Record<SiteId, Site>;
export declare const APP_PATHS: {
  model: string;
  gallery: string;
  commandReference: string;
  modelDocs: string;
  data: string;
  ephemerisProvenance: string;
  bibliographyData: string;
  bibliographyApi: string;
  /** Trajectory import documentation (format, transform, loading; issue #71). */
  trajectoryDocs: string;
  /** Bundled example trajectory file, loadable with modelUrl(..., { trajectory }). */
  trajectoryExample: string;
  /** Bundled 1-minute trajectory of the validated flyby (closest approach, issue #72). */
  trajectoryFlybyValidation: string;
};
export declare const REPOSITORY: { url: string; branch: string; issues: string; discussions: string };
export declare const EXTERNAL_LINKS: { facebook: string; artastra: string };
export declare const GALLERY: GalleryItem[];

export declare function appUrl(path: string): string;
export declare function modelUrl(
  mode: ModelMode,
  options?: {
    body?: string;
    date?: string;
    /** Path on the same site to an astra-trajectory/1 file to load when the model opens (?trajectory=). */
    trajectory?: string;
    hash?: string;
  },
): string;
export declare function galleryUrl(id: string): string;
export declare function siteUrl(siteId: SiteId, page?: string): string;
export declare function siteForMode(mode: string): Site;
export declare function repositoryUrl(path?: string): string;
export declare function siteOutputDir(siteId: SiteId): string | null;
