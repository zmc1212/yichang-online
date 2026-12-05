// Native map bundles and the game share one Three.js instance through the import map.
export const threeRuntime = {
  name: 'shared-three-runtime',
  setup(build) {
    build.onResolve({ filter: /^three$/ }, ({ path }) => ({ path, external: true }));
  },
};
