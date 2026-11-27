import { Component, type ErrorInfo, type ReactNode } from "react";
import { RotateCcw, TriangleAlert } from "lucide-react";

interface ErrorBoundaryState {
  error: Error | null;
}

/**
 * Last-resort guard for rendering failures. A single broken page must not leave
 * the whole desktop window white with no way out, so we show the error and a
 * reload action instead of swallowing it.
 */
export class ErrorBoundary extends Component<{ children: ReactNode }, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    // Keep the stack in the console for diagnosis; never send it anywhere.
    console.error("Unhandled render error", error, info.componentStack);
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;

    return (
      <div className="flex min-h-screen items-center justify-center bg-app px-4">
        <div className="w-full max-w-md rounded-[12px] border border-line bg-panel p-6">
          <div className="flex items-center gap-2 text-[13px] font-semibold text-ink">
            <TriangleAlert size={16} className="text-bad" />
            界面遇到未处理的错误
          </div>
          <p className="mt-2 text-[11.5px] leading-relaxed text-ink-2">
            这通常来自一次失败的渲染。你可以重新加载应用；项目数据仍保存在本地，不会因为重新加载而丢失。
          </p>
          <pre className="mt-3 max-h-32 overflow-auto rounded-[8px] border border-line bg-panel-2 px-3 py-2 font-mono text-[10px] leading-relaxed text-ink-3">
            {error.message}
          </pre>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-4 inline-flex h-8 items-center gap-1.5 rounded-[8px] bg-accent px-3 text-[12px] font-medium text-white transition-[filter] hover:brightness-110"
          >
            <RotateCcw size={12} />
            重新加载
          </button>
        </div>
      </div>
    );
  }
}
