const defaults: Record<string, string> = {
    cyan: '#00AEEF', magenta: '#EC008C', yellow: '#FFF200', black: '#111111', white: '#F4F4F4',
};

// Choose black or white lettering using relative luminance of the actual ink.
export function inkColor(name: string, value?: string | null) {
    const hex = value?.trim().replace(/^#/, '') ?? '';
    const full = hex.length === 3 ? hex.replace(/./g, digit => digit + digit) : hex;
    const backgroundColor = /^[a-f0-9]{6}$/i.test(full)
        ? '#' + full
        : defaults[name.toLowerCase()] ?? '#808080';
    const [r, g, b] = [1, 3, 5].map(start => {
        const c = parseInt(backgroundColor.slice(start, start + 2), 16) / 255;
        return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    return { backgroundColor, color: luminance > 0.1791 ? '#000' : '#fff' };
}
