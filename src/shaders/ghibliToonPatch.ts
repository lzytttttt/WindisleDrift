import * as THREE from 'three';
import { SHARED_ART_UNIFORMS } from './sharedArtUniforms';

interface GhibliToonState {
  rimScale: number;
  uniforms?: Record<string, THREE.IUniform>;
}

const PATCH_KEY = 'ghibliToonV11';

/**
 * Injects the v1.1 Ghibli toon response into a stock MeshToonMaterial:
 * cool shadow tint, warm sun-facing rim light and a stable program cache key.
 */
export function patchGhibliToonMaterial(
  material: THREE.MeshToonMaterial,
  options: { rimScale?: number } = {},
): THREE.MeshToonMaterial {
  let state = material.userData[PATCH_KEY] as GhibliToonState | undefined;
  if (!state) {
    state = { rimScale: options.rimScale ?? 1 };
    material.userData[PATCH_KEY] = state;
    material.customProgramCacheKey = () => 'ghibli-toon-v11';

    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, {
        uSunDir: SHARED_ART_UNIFORMS.uSunDir,
        uShadowTint: SHARED_ART_UNIFORMS.uShadowTint,
        uShadowTintStrength: SHARED_ART_UNIFORMS.uShadowTintStrength,
        uRimColor: SHARED_ART_UNIFORMS.uRimColor,
        uRimStrength: SHARED_ART_UNIFORMS.uRimStrength,
        uLocalRimScale: { value: state!.rimScale },
      });
      state!.uniforms = shader.uniforms;

      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          /* glsl */ `#include <common>
varying vec3 vWorldPosGhibli;
varying vec3 vWorldNormalGhibli;`,
        )
        .replace(
          '#include <begin_vertex>',
          /* glsl */ `#include <begin_vertex>
vec4 ghibliWorldPosition = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
  ghibliWorldPosition = instanceMatrix * ghibliWorldPosition;
#endif
vWorldPosGhibli = (modelMatrix * ghibliWorldPosition).xyz;`,
        )
        .replace(
          '#include <defaultnormal_vertex>',
          /* glsl */ `#include <defaultnormal_vertex>
vWorldNormalGhibli = transformNormalByInverseViewMatrix(transformedNormal, viewMatrix);`,
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          /* glsl */ `#include <common>
uniform vec3 uSunDir;
uniform vec3 uShadowTint;
uniform float uShadowTintStrength;
uniform vec3 uRimColor;
uniform float uRimStrength;
uniform float uLocalRimScale;
varying vec3 vWorldPosGhibli;
varying vec3 vWorldNormalGhibli;`,
        )
        .replace(
          '#include <dithering_fragment>',
          /* glsl */ `#include <dithering_fragment>
vec3 ghibliN = normalize(vWorldNormalGhibli);
vec3 ghibliV = normalize(cameraPosition - vWorldPosGhibli);
float ghibliNdotL = dot(ghibliN, normalize(uSunDir));

// 1) Cool blue-violet bounce in the back-lit shadow planes.
float ghibliShadowMask = 1.0 - smoothstep(-0.18, 0.22, ghibliNdotL);
gl_FragColor.rgb = mix(
  gl_FragColor.rgb,
  gl_FragColor.rgb * uShadowTint * 1.45,
  ghibliShadowMask * uShadowTintStrength
);

// 2) Fresnel rim only where the surface still catches the sun.
float ghibliFresnel = pow(1.0 - max(dot(ghibliN, ghibliV), 0.0), 3.2);
float ghibliSunWrap = smoothstep(-0.25, 0.55, ghibliNdotL);
gl_FragColor.rgb += uRimColor * ghibliFresnel * ghibliSunWrap * uRimStrength * uLocalRimScale;`,
        );
    };
  } else if (options.rimScale !== undefined) {
    state.rimScale = options.rimScale;
    if (state.uniforms) state.uniforms.uLocalRimScale.value = options.rimScale;
  }
  return material;
}
