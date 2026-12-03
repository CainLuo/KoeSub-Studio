import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

// The stores are module singletons and React Testing Library mounts into
// `document.body`: without this, one render leaks into the next test.
afterEach(cleanup);
