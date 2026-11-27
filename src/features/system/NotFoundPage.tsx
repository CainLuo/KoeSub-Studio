import { Link } from "react-router-dom";
import { Compass } from "lucide-react";
import { EmptyState } from "@/components/ui/EmptyState";
import { Button } from "@/components/ui/Button";

export function NotFoundPage() {
  return (
    <div className="flex min-h-[60vh] items-center justify-center">
      <EmptyState
        icon={<Compass size={18} />}
        title="找不到这个页面"
        description="页面可能已移动，或者尚未在当前 Phase 中实现。"
        action={
          <Link to="/">
            <Button variant="secondary">返回工作台</Button>
          </Link>
        }
      />
    </div>
  );
}
