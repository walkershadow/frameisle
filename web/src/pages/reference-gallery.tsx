import { translate } from "@/i18n";
import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { ReferenceGallery } from "@/components/reference-gallery";
import { galleryOrigin, receiveRecipe, stageRecipe } from "@/lib/reference-gallery";

export function GalleryReceiver() {
    const navigate = useNavigate();
    const [status, setStatus] = useState(translate("gallery.receiving"));
    useEffect(() => {
        const source = window.opener;
        if (!source) {
            setStatus(translate("gallery.disconnected"));
            return;
        }
        let accepted = false;
        const timeout = setTimeout(() => setStatus(translate("gallery.timeout")), 15000);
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
                setStatus(err instanceof Error ? err.message : translate("gallery.failed"));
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
            <Link to="/gallery">{translate("gallery.open")}</Link>
        </main>
    );
}
export default function GalleryPage() {
    const [params] = useSearchParams();
    const navigate = useNavigate();
    return <ReferenceGallery ticket={params.get("ticket") || undefined} tab={params.has("ticket") ? "handoff" : params.get("tab") === "mixes" ? "mixes" : "portrait"} onClose={() => navigate("/assets", { replace: true })} />;
}
