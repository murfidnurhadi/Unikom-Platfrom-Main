import { defineConfig } from 'vite'

// Keep the renderer cacheable independently from the station model.
export default defineConfig({
  base: './',
  optimizeDeps: {
    exclude: ['3d-tiles-renderer'],
  },
  worker: { format: 'es' },
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'vrm', test: /@pixiv\/three-vrm/ },
            { name: 'three-core', test: /three\.core\.js$/, priority: 3 },
            { name: 'three-tsl', test: /three\.tsl\.js$/, priority: 2 },
            { name: 'three-renderer', test: /three\.(?:webgpu|module)\.js$/, priority: 1 },
          ],
        },
      },
    },
  },
})