import * as THREE from 'three';

/**
 * v0.6 singleton art-texture pipeline. Every 3D map is loaded once, shared by
 * terrain / architecture / props, and degrades to a 1x1 neutral pixel when a
 * file is missing so the world can never be blocked by a static asset.
 */
export interface LoadedArtTextures {
  paperGrain: THREE.Texture;
  paintedGrass: THREE.Texture;
  paintedCliff: THREE.Texture;
  paintedWood: THREE.Texture;
}

export function assetUrl(path: string): string {
  const base = import.meta.env.BASE_URL || './';
  const prefix = base.endsWith('/') ? base : `${base}/`;
  return `${prefix}${path.replace(/^\/+/, '')}`;
}

const FILES = {
  paperGrain: 'assets/textures/watercolor_paper_grain.webp',
  paintedGrass: 'assets/textures/painted_grass_meadow.webp',
  paintedCliff: 'assets/textures/painted_cliff_rock.webp',
  paintedWood: 'assets/textures/painted_wood_planks.webp',
} as const;

type TextureKey = keyof typeof FILES;

let fallbackMap: Partial<Record<TextureKey, THREE.Texture>> = {};
let loadedTextures: LoadedArtTextures | null = null;
let loading: Promise<LoadedArtTextures> | null = null;
let paperImage: HTMLImageElement | null = null;
let paperImageLoading: Promise<HTMLImageElement | null> | null = null;

/** Neutral stand-ins tuned to each map's average so shader modulation stays 1:1. */
const FALLBACK_RGB: Record<TextureKey, [number, number, number]> = {
  paperGrain: [240, 236, 226],
  paintedGrass: [122, 158, 87],
  paintedCliff: [154, 148, 138],
  paintedWood: [210, 185, 150],
};

function fallbackTexture(key: TextureKey): THREE.Texture {
  const cached = fallbackMap[key];
  if (cached) return cached;
  const [r, g, b] = FALLBACK_RGB[key];
  const texture = new THREE.DataTexture(new Uint8Array([r, g, b, 255]), 1, 1, THREE.RGBAFormat);
  // v0.7: colour fallbacks must decode exactly like the painted WebP maps so
  // the terrain's linear-space normalisation stays 1:1 in both paths.
  texture.colorSpace = isColorTexture(key) ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  texture.needsUpdate = true;
  texture.name = `ArtTextureFallback:${key}`;
  texture.userData.sharedResource = true;
  fallbackMap[key] = texture;
  return texture;
}

/** The paper fibre mask is data, not colour: it must never be sRGB-decoded. */
function isColorTexture(key: TextureKey): boolean {
  return key !== 'paperGrain';
}

function textureSet(): LoadedArtTextures {
  if (!loadedTextures) {
    loadedTextures = {
      paperGrain: fallbackTexture('paperGrain'),
      paintedGrass: fallbackTexture('paintedGrass'),
      paintedCliff: fallbackTexture('paintedCliff'),
      paintedWood: fallbackTexture('paintedWood'),
    };
  }
  return loadedTextures;
}

function prepareTexture(
  texture: THREE.Texture,
  maxAnisotropy: number,
  isColorData = true,
): THREE.Texture {
  const anisotropy = Number.isFinite(maxAnisotropy) ? Math.floor(maxAnisotropy) : 1;
  texture.colorSpace = isColorData ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = Math.min(4, Math.max(1, anisotropy));
  texture.userData.sharedResource = true;
  texture.needsUpdate = true;
  return texture;
}

function loadOne(
  loader: THREE.TextureLoader,
  key: TextureKey,
  maxAnisotropy: number,
): Promise<THREE.Texture> {
  return new Promise((resolve) => {
    let settled = false;
    let timer = 0;
    const finish = (texture: THREE.Texture): void => {
      if (settled) return;
      settled = true;
      if (timer) window.clearTimeout(timer);
      resolve(texture);
    };
    // A stalled request must never hold the boot plate hostage.
    timer = window.setTimeout(() => {
      console.warn(`[Windisle Drift] art texture timed out: ${FILES[key]}`);
      finish(fallbackTexture(key));
    }, 3000);
    try {
      loader.load(
        assetUrl(FILES[key]),
        (texture) => {
          try {
            texture.name = `Art:${key}`;
            finish(prepareTexture(texture, maxAnisotropy, isColorTexture(key)));
          } catch (error) {
            console.warn(`[Windisle Drift] art texture setup failed: ${FILES[key]}`, error);
            finish(fallbackTexture(key));
          }
        },
        undefined,
        (error) => {
          console.warn(`[Windisle Drift] art texture failed: ${FILES[key]}`, error);
          finish(fallbackTexture(key));
        },
      );
    } catch (error) {
      console.warn(`[Windisle Drift] art texture loader threw: ${FILES[key]}`, error);
      finish(fallbackTexture(key));
    }
  });
}

export class TextureLibrary {
  /** Load the four WebGL maps in parallel; safe to call more than once. */
  static load(renderer?: THREE.WebGLRenderer): Promise<LoadedArtTextures> {
    if (loading) return loading;
    const maxAnisotropy = renderer?.capabilities.getMaxAnisotropy() ?? 4;
    const loader = new THREE.TextureLoader();
    loading = Promise.all(
      (Object.keys(FILES) as TextureKey[]).map((key) => loadOne(loader, key, maxAnisotropy)),
    )
      .then(([paperGrain, paintedGrass, paintedCliff, paintedWood]) => {
        const textures = { paperGrain, paintedGrass, paintedCliff, paintedWood };
        loadedTextures = textures;
        void TextureLibrary.loadPaperImage();
        return textures;
      })
      .catch((error) => {
        // Recover even if an unexpected loader error escapes the per-map fallback.
        console.warn('[Windisle Drift] art texture pipeline failed, using fallbacks', error);
        loading = null;
        return textureSet();
      });
    return loading;
  }

  /** Synchronous view used by builders; neutral fallbacks before boot loads. */
  static get textures(): LoadedArtTextures {
    return textureSet();
  }

  /** DOM <img> copy of the cold-press paper, used by the CSS overlay and postcards. */
  static loadPaperImage(): Promise<HTMLImageElement | null> {
    if (paperImageLoading) return paperImageLoading;
    paperImageLoading = new Promise((resolve) => {
      const image = new Image();
      image.decoding = 'async';
      image.onload = () => {
        paperImage = image;
        resolve(image);
      };
      image.onerror = () => resolve(null);
      image.src = assetUrl(FILES.paperGrain);
    });
    return paperImageLoading;
  }

  static get paperImage(): HTMLImageElement | null {
    return paperImage;
  }
}
