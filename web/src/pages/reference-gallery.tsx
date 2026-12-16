import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { ReferenceGallery } from "@/components/reference-gallery";
import { galleryOrigin, receiveRecipe, stageRecipe } from "@/lib/reference-gallery";

export function GalleryReceiver() {
    const navigate = useNavigate();
    const [status, setStatus] = useState("正在接收搭配…");
    useEffect(() => {
        const source = window.opener;
        if (!source) {
            setStatus("连接已断开，请从图库重新发送搭配。");
            return;
        }
        let accepted = false;
        const timeout = setTimeout(() => setStatus("未收到搭配，请回到图库重试。"), 15000);
        function listen(event: MessageEvent) {
            if (accepted) return;
            try {
                const recipe = receiveRecipe(event, source);
                if (!recipe) return;
                const key = stageRecipe(recipe, "handoff");
                accepted = true;
                window.opener = null;
                navigate("/gallery?promo=ai-girls-gallery&ticket=" + key, { replace: true });
            } catch (err) {
                clearTimeout(timeout);
                setStatus(err instanceof Error ? err.message : "接收搭配失败");
            }
        }
        window.addEventListener("message", listen);
        source.postMessage("frameisle.ready", galleryOrigin);
        return () => {
            clearTimeout(timeout);
            window.removeEventListener("message", listen);
        };
    }, [navigate]);
    return (
        <main className="grid min-h-screen place-content-center gap-5 text-center">
            <p>{status}</p>
            <Link to="/gallery">打开灵感图库</Link>
        </main>
    );
}
export default function GalleryPage() {
    const [params] = useSearchParams();
    const navigate = useNavigate();
    return <ReferenceGallery ticket={params.get("ticket") || undefined} tab={params.has("ticket") ? "handoff" : "portrait"} onClose={() => navigate("/assets", { replace: true })} />;
}
