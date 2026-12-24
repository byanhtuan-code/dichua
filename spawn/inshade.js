// What the sun sees: one picture, drawn every frame as the game does it.
const SIZE = 4096;
export const side = SIZE;
export const textures = { inShade: { format: "depth32float", size: [SIZE, SIZE] } };
export const inSun = (view, out) => {
  out.at.space = 2; out.at.x = out.at.y = out.at.z = 0; out.rotation.x = out.rotation.y = out.rotation.z = 0;
  out.fov = 0; out.size.x = 2; out.size.y = 2; out.size.z = 2; out.resolution.x = SIZE; out.resolution.y = SIZE;
};
export const passes = [{ label: "instar shadows", shader: "inCasts", target: "inShade", camera: inSun, times: () => 1, pipeline: { cullMode: "none" } }];
