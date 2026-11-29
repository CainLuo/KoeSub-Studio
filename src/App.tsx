import { useEffect } from "react";
import { HashRouter, Route, Routes } from "react-router-dom";
import { AppShell } from "@/components/layout/AppShell";
import { Toaster } from "@/components/ui/Toaster";
import { DashboardPage } from "@/features/dashboard/DashboardPage";
import { ProjectsPage } from "@/features/projects/ProjectsPage";
import { ModelCenterPage } from "@/features/models/ModelCenterPage";
import { ModelLabPage } from "@/features/lab/ModelLabPage";
import { ReviewPage } from "@/features/review/ReviewPage";
import { EditorPage } from "@/features/editor/EditorPage";
import { SettingsPage } from "@/features/settings/SettingsPage";
import { NotFoundPage } from "@/features/system/NotFoundPage";
import { useAppStore } from "@/store/appStore";
import { useModelStore } from "@/store/modelStore";
import { useProjectStore } from "@/store/projectStore";
import { useRuntimeStore } from "@/store/runtimeStore";
import { useSystemStore } from "@/store/systemStore";

export function App() {
  const settings = useAppStore((state) => state.settings);
  const hydrateSettings = useAppStore((state) => state.hydrate);
  const detectHardware = useSystemStore((state) => state.detect);
  const hydrateProjects = useProjectStore((state) => state.hydrate);
  const hydrateModels = useModelStore((state) => state.hydrate);
  const hydrateRuntimes = useRuntimeStore((state) => state.hydrate);

  // Probe once per launch; the store reports why detection is unavailable
  // instead of falling back to a cached or invented profile.
  useEffect(() => {
    void detectHardware();
  }, [detectHardware]);

  // Settings come from the `settings` row before the first paint settles; a
  // read failure is reported in the settings page, not swallowed.
  useEffect(() => {
    void hydrateSettings();
  }, [hydrateSettings]);

  // Load persisted projects and cues once per launch; the store reports a
  // database that cannot be opened instead of showing invented rows.
  useEffect(() => {
    void hydrateProjects();
  }, [hydrateProjects]);

  // Installed model state comes from `model_files` rows, i.e. from files that
  // were downloaded and hashed on this machine.
  useEffect(() => {
    void hydrateModels();
  }, [hydrateModels]);

  // Runtime install state comes from `runtime_components` rows plus a check that
  // the binaries are still on disk, never from the catalogue alone.
  useEffect(() => {
    void hydrateRuntimes();
  }, [hydrateRuntimes]);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = settings.theme;
    root.dataset.density = settings.density;
    root.style.setProperty("--motion-scale", settings.reduceMotion ? "0" : "1");
  }, [settings.theme, settings.density, settings.reduceMotion]);

  return (
    <HashRouter>
      <Routes>
        <Route element={<AppShell />}>
          <Route path="/" element={<DashboardPage />} />
          <Route path="/projects" element={<ProjectsPage />} />
          <Route path="/models" element={<ModelCenterPage />} />
          <Route path="/lab" element={<ModelLabPage />} />
          <Route path="/review" element={<ReviewPage />} />
          <Route path="/editor" element={<EditorPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Routes>
      <Toaster />
    </HashRouter>
  );
}
