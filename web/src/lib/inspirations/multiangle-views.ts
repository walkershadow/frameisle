export const multiangleViews = [
    { id: "full-front", title: "全身正面", instruction: "Full body head to toe, straight front view, facing camera, feet visible." },
    { id: "full-side", title: "全身侧面", instruction: "Full body head to toe, exact 90-degree left profile, facing left, feet visible." },
    { id: "full-back", title: "全身背面", instruction: "Full body head to toe, straight back view, back of head toward camera, feet visible." },
    { id: "face-front", title: "面部正面", instruction: "Head and shoulders portrait, straight front view, face looking at camera." },
    { id: "face-side", title: "面部侧面", instruction: "Head and shoulders portrait, exact 90-degree left profile, looking left." },
    { id: "face-back", title: "头部背面", instruction: "Head and shoulders portrait from directly behind, back of head and hair detail, no face visible." },
] as const;

export function multiangleViewPrompt(instruction: string) {
    return `Edit the supplied reference into ONE photorealistic character reference photograph. Preserve exactly the same clearly adult person, facial structure, eye color, skin tone, hairstyle, clothing colors, clothing cut and accessories. ${instruction} Plain warm gray seamless studio background, soft even lighting, neutral relaxed pose. Maintain the same adult identity and body proportions. Remove scene props and handheld objects; keep clothing and headwear. No other person, no multiple panels, no text, no logo, no collage. Do not invent a new face.`;
}
