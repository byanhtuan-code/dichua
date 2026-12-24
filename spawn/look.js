// What lies behind everything: nothing but dusk.
export const shader = `
fn sky(direction: vec3f) -> vec3f { return vec3f(0.004, 0.005, 0.005); }
fn environment(direction: vec3f) -> vec3f { return vec3f(0.004, 0.005, 0.005); }
`;
