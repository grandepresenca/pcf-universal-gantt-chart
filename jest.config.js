// jest.config.js — unit tests for pure logic (ts-jest).
// Install (dev deps):
//   npm i -D jest ts-jest @types/jest
// package.json scripts:
//   "test": "jest --coverage"   (the gate: fails if there are no tests, and
//                                enforces coverageThreshold on every run)
//   "test:watch": "jest --watch"
module.exports = {
  preset: "ts-jest",
  testEnvironment: "node", // pure logic; no DOM needed. Use "jsdom" only if a test touches React.
  roots: ["<rootDir>/UniversalGanttChartComponent"],
  testMatch: ["**/*.test.ts", "**/*.test.tsx"],
  collectCoverageFrom: [
    "UniversalGanttChartComponent/**/*.{ts,tsx}",
    "!UniversalGanttChartComponent/**/*.test.{ts,tsx}",
    "!UniversalGanttChartComponent/generated/**",
  ],
  // Per-module thresholds for the pure logic we add. Raise as coverage grows.
  coverageThreshold: {
    "./UniversalGanttChartComponent/columns.ts": {
      branches: 90, functions: 100, lines: 95, statements: 95,
    },
    "./UniversalGanttChartComponent/hierarchy.ts": {
      branches: 90, functions: 100, lines: 90, statements: 90,
    },
    "./UniversalGanttChartComponent/task-mapping.ts": {
      branches: 100, functions: 100, lines: 100, statements: 100,
    },
    "./UniversalGanttChartComponent/list-layout.ts": {
      branches: 100, functions: 100, lines: 100, statements: 100,
    },
    "./UniversalGanttChartComponent/print-timeline.ts": {
      branches: 100, functions: 100, lines: 100, statements: 100,
    },
    "./UniversalGanttChartComponent/print-report.ts": {
      branches: 100, functions: 100, lines: 100, statements: 100,
    },
    "./UniversalGanttChartComponent/print-delivery.ts": {
      branches: 100, functions: 100, lines: 100, statements: 100,
    },
    "./UniversalGanttChartComponent/row-styles.ts": {
      branches: 100, functions: 100, lines: 100, statements: 100,
    },
    "./UniversalGanttChartComponent/paging.ts": {
      branches: 100, functions: 100, lines: 100, statements: 100,
    },
    "./UniversalGanttChartComponent/column-widths.ts": {
      branches: 100, functions: 100, lines: 100, statements: 100,
    },
    "./UniversalGanttChartComponent/timeline-position.ts": {
      branches: 100, functions: 100, lines: 100, statements: 100,
    },
    "./UniversalGanttChartComponent/timeline-keeper.ts": {
      branches: 90, functions: 100, lines: 95, statements: 95,
    },
    "./UniversalGanttChartComponent/settings.ts": {
      branches: 100, functions: 100, lines: 100, statements: 100,
    },
    "./UniversalGanttChartComponent/wbs.ts": {
      branches: 100, functions: 100, lines: 100, statements: 100,
    },
  },
};