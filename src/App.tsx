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
import { useSystemStore } from "@/store/systemStore";

export function App() {
  const settings = useAppStore((state) => state.settings);
  const detectHardware = useSystemStore((state) => state.detect);

  // Probe once per launch; the store reports why detection is unavailable
  // instead of falling back to a cached or invented profile.
  useEffect(() => {
    void detectHardware();
  }, [detectHardware]);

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
