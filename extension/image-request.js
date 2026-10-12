// Explicit requests only: questions about generating images remain text chat.
export function imageRequest(message) {
    const command = /^\/image\s+([\s\S]+)$/i.exec(message.trim());
    if (command) return command[1].trim();
    const request = /^(?:(?:can|could|would) you\s+|(?:puedes|podrías)\s+)?(?:please\s+|por favor[,]?\s+)?(?:generate|create|draw|render|make|genera|generar|crea|crear|dibuja|dibujar|haz)\s+(?:(?:me|for me)\s+)?(?:(?:an?|una?|some)\s+)?([\s\S]+)$/i.exec(message.trim());
    if (!request) return null;

    // Visual modifiers belong to the image prompt. Keep metarequests such as
    // "create a Python script to generate an image" in ordinary text chat.
    const subject = /^((?:(?:realistic|photorealistic|photo-realistic|hyperrealistic|detailed|highly|very|cinematic|beautiful|stunning|colorful|colourful|vivid|dramatic|minimalist|abstract|artistic|digital|square|portrait|landscape|wide|panoramic|black-and-white|monochrome|anime|cartoon|pixel-art|3d|4k|8k|realista|fotorrealista|detallada|detallado|cinematográfica|cinematográfico|hermosa|hermoso|bonita|bonito|colorida|colorido)\s+)*)(image|picture|photo|photograph|illustration|imagen|foto|fotografía|ilustración)\b\s*(?:((?:of|showing|depicting|de|del|con)\s+|:\s*))?([\s\S]+)$/i.exec(request[1]);
    if (!subject) return null;
    const [, modifiers, noun, relationship = '', description] = subject;
    if (!description.trim()) return null;
    return modifiers.trim()
        ? `${modifiers}${noun} ${relationship}${description}`.trim()
        : description.trim();
}
