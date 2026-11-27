import { create } from "zustand";
import type { ModelRecord, TestRun } from "@/domain/types";
import { modelCatalog } from "@/data/modelCatalog";
import { demoFixturesEnabled, demoTestRuns } from "@/fixtures";

interface ModelState {
  models: ModelRecord[];
  testRuns: TestRun[];
  removeVariant: (modelId: string, variantId: string) => void;
  setDefaultVariant: (modelId: string, variantId: string) => void;
  addTestRun: (run: TestRun) => void;
  clearTestRuns: () => void;
}

/**
 * Model installation state.
 *
 * Installing requires the `download_model` command (Phase 2), so nothing is
 * installed here and no progress is simulated. Test history stays empty until a
 * real engine produces a measured run; demo fixtures only load when explicitly
 * enabled.
 */
export const useModelStore = create<ModelState>()((set) => ({
  models: modelCatalog,
  testRuns: demoFixturesEnabled ? demoTestRuns : [],

  removeVariant: (modelId, variantId) =>
    set((state) => ({
      models: state.models.map((model) =>
        model.id !== modelId
          ? model
          : {
              ...model,
              variants: model.variants.map((variant) =>
                variant.id !== variantId
                  ? variant
                  : { ...variant, installed: false, downloadState: "idle", downloadProgress: 0 },
              ),
            },
      ),
    })),

  setDefaultVariant: (modelId, variantId) =>
    set((state) => ({
      models: state.models.map((model) =>
        model.id === modelId ? { ...model, defaultVariantId: variantId } : model,
      ),
    })),

  addTestRun: (run) => set((state) => ({ testRuns: [run, ...state.testRuns].slice(0, 40) })),

  clearTestRuns: () => set({ testRuns: [] }),
}));
