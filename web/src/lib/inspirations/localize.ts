import { currentLocale } from "@/i18n";
import type { CreationInspiration } from "./catalog";
import tagEnglish from "./tag-english.json";

/** Only built-in content is localized. User edits are applied afterwards. */
export function localizeInspiration(item: CreationInspiration, locale = currentLocale()): CreationInspiration {
    if (locale === "zh-CN" || !item.english) return item;
    return { ...item, title: item.english.title, description: item.english.description, prompt: item.english.prompt, promptZh: undefined, tags: item.tags?.map((tag) => (tagEnglish as Record<string, string>)[tag] ?? tag) };
}
