import { Globe } from "lucide-react";
import { Button } from "@/components/ui/Button";

/**
 * Shown only after an install or download failed on the official source. It
 * switches the saved download source to the mirror and runs the same request
 * again; the bytes are still checked against the same SHA-256 (ADR-025).
 */
export function MirrorRetryButton({
  onRetry,
  disabled = false,
}: {
  onRetry: () => void;
  disabled?: boolean;
}) {
  return (
    <Button
      size="xs"
      variant="subtle"
      icon={<Globe size={10} />}
      disabled={disabled}
      title="官方源下载失败时，可改用国内镜像重试；内容仍按同一 SHA-256 校验"
      onClick={onRetry}
    >
      改用国内镜像
    </Button>
  );
}
