import { useCallback, useEffect, useRef, useState } from "react";
import type { TestLogLine, TestRun, TestRunStatus } from "@/domain/types";
import {
  EngineUnavailableError,
  LabCancelledError,
  LabDesktopRequiredError,
  runLabTest,
  type LabRequest,
} from "@/services/labService";
import { useModelStore } from "@/store/modelStore";
import { useAppStore } from "@/store/appStore";

export interface LabRunnerState {
  status: TestRunStatus;
  progress: number;
  stageLabel: string;
  logs: TestLogLine[];
  run: TestRun | null;
  start: (request: LabRequest) => Promise<void>;
  cancel: () => void;
  reset: () => void;
}

export function useLabRunner(): LabRunnerState {
  const addTestRun = useModelStore((state) => state.addTestRun);
  const pushToast = useAppStore((state) => state.pushToast);
  const [status, setStatus] = useState<TestRunStatus>("idle");
  const [progress, setProgress] = useState(0);
  const [stageLabel, setStageLabel] = useState("");
  const [logs, setLogs] = useState<TestLogLine[]>([]);
  const [run, setRun] = useState<TestRun | null>(null);
  const controllerRef = useRef<AbortController | null>(null);
  const runningRef = useRef(false);

  useEffect(() => {
    return () => {
      controllerRef.current?.abort();
    };
  }, []);

  const start = useCallback(
    async (request: LabRequest) => {
      if (runningRef.current) return;
      runningRef.current = true;
      const controller = new AbortController();
      controllerRef.current = controller;
      setStatus("running");
      setProgress(0);
      setStageLabel("准备");
      setLogs([]);
      setRun(null);

      try {
        const result = await runLabTest(request, {
          signal: controller.signal,
          onProgress: (value, label) => {
            setProgress(value);
            setStageLabel(label);
          },
          onLog: (line) => setLogs((current) => [...current, line]),
        });
        setRun(result);
        setStatus(result.status);
        addTestRun(result);
        pushToast({
          tone: result.status === "passed" ? "good" : "bad",
          title: result.status === "passed" ? "测试完成" : "测试失败",
          description:
            result.status === "passed"
              ? `${result.modelName} · ${result.metrics.loadMs ?? "—"} ms 加载`
              : result.errorSummary,
        });
      } catch (error) {
        if (error instanceof LabCancelledError) {
          setStatus("cancelled");
          setStageLabel("已取消");
          setLogs((current) => [
            ...current,
            {
              id: `cancel-${Date.now()}`,
              at: new Date().toISOString(),
              level: "warn",
              message: "测试由用户取消，未保存测试记录",
            },
          ]);
        } else if (error instanceof EngineUnavailableError) {
          // No runtime exists yet: record the failure but never store a run,
          // because a run without measurements would look like real data.
          setStatus("failed");
          setProgress(0);
          setStageLabel("未实现");
          pushToast({ tone: "bad", title: "测试未执行", description: error.message });
        } else if (error instanceof LabDesktopRequiredError) {
          // Browser preview: no files, no database. Nothing ran, so nothing is
          // shown as a result or stored.
          setStatus("failed");
          setProgress(0);
          setStageLabel("需要桌面应用");
          setLogs((current) => [
            ...current,
            {
              id: `desktop-${Date.now()}`,
              at: new Date().toISOString(),
              level: "warn",
              message: error.message,
            },
          ]);
          pushToast({ tone: "warn", title: "需要桌面应用", description: error.message });
        } else {
          const message = error instanceof Error ? error.message : String(error);
          setStatus("failed");
          setStageLabel("运行错误");
          setLogs((current) => [
            ...current,
            {
              id: `error-${Date.now()}`,
              at: new Date().toISOString(),
              level: "error",
              message: `未预期的测试错误：${message}`,
            },
          ]);
          pushToast({ tone: "bad", title: "测试异常终止", description: message });
        }
      } finally {
        runningRef.current = false;
        controllerRef.current = null;
      }
    },
    [addTestRun, pushToast],
  );

  const cancel = useCallback(() => {
    controllerRef.current?.abort();
  }, []);

  const reset = useCallback(() => {
    if (runningRef.current) return;
    setStatus("idle");
    setProgress(0);
    setStageLabel("");
    setLogs([]);
    setRun(null);
  }, []);

  return { status, progress, stageLabel, logs, run, start, cancel, reset };
}
