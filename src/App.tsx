import { useEffect } from "react";
import { HashRouter, Route, Routes } from "react-router-dom";
import { AppShell } from "@/components/layout/AppShell";
import { Toaster } from "@/components/ui/Toaster";
import { HomePage } from "@/features/home/HomePage";
import { ProjectPage } from "@/features/project/ProjectPage";
import { ModelCenterPage } from "@/features/models/ModelCenterPage";
import { SettingsPage } from "@/features/settings/SettingsPage";
import { NotFoundPage } from "@/features/system/NotFoundPage";
import { useAppStore } from "@/store/appStore";
import { useModelStore } from "@/store/modelStore";
import { useProjectStore } from "@/store/projectStore";
import { useRuntimeStore } from "@/store/runtimeStore";

export function App() {
  const settings = useAppStore((state) => state.settings);
  const hydrateSettings = useAppStore((state) => state.hydrate);
  const hydrateProjects = useProjectStore((state) => state.hydrate);
  const hydrateModels = useModelStore((state) => state.hydrate);
  const hydrateRuntimes = useRuntimeStore((state) => state.hydrate);

  useEffect(() => {
    void hydrateSettings();
  }, [hydrateSettings]);

  useEffect(() => {
    void hydrateProjects();
  }, [hydrateProjects]);

  useEffect(() => {
    void hydrateModels();
  }, [hydrateModels]);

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
          <Route path="/" element={<HomePage />} />
          <Route path="/project/:id" element={<ProjectPage />} />
          <Route path="/models" element={<ModelCenterPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Routes>
      <Toaster />
    </HashRouter>
  );
}
