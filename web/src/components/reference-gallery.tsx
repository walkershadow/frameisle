import { lazy, Suspense, type ComponentProps } from "react";
const Gallery = lazy(() => import("./reference-gallery-modal"));
export function ReferenceGallery(props: ComponentProps<typeof Gallery>) {
    return (
        <Suspense fallback={null}>
            <Gallery {...props} />
        </Suspense>
    );
}
