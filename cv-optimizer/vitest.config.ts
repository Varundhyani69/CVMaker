import { defineConfig } from 'vitest/config';

export default defineConfig({
    test: {
        include: ['src/**/*.{test,property.test}.ts'],
        environment: 'node',
        // Property tests that touch disk (CV_Library persistence/listing/invalid,
        // each running ~100 fast-check iterations with multiple file writes) and
        // the real XeLaTeX compile integration test can exceed the default 5s
        // limit on a cold/busy machine. A generous global timeout keeps them
        // reliable without reducing the iteration count below the design's
        // ≥100-example requirement.
        testTimeout: 30000,
    },
});
