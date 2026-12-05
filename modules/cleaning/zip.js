function crc32(bytes) {
    let crc = 0xffffffff;
    for (const byte of bytes) {
        crc ^= byte;
        for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
    return (crc ^ 0xffffffff) >>> 0;
}

function uint16(value) { return [value & 255, (value >>> 8) & 255]; }
function uint32(value) { return [value & 255, (value >>> 8) & 255, (value >>> 16) & 255, (value >>> 24) & 255]; }

// A minimal uncompressed ZIP writer avoids adding a third-party dependency.
export async function createZip(files) {
    if (files.length >= 0xffff) throw new Error("Слишком много файлов для ZIP.");
    const encoder = new TextEncoder();
    const local = [];
    const central = [];
    let offset = 0;
    for (const file of files) {
        const name = encoder.encode(file.name);
        if (name.length > 0xffff || offset + 30 + name.length + file.blob.size >= 0xffffffff) throw new Error("Объём превышает ограничение формата ZIP.");
        const data = new Uint8Array(await file.blob.arrayBuffer());
        const crc = crc32(data);
        const header = Uint8Array.from([80, 75, 3, 4, 20, 0, 0, 8, 0, 0, 0, 0, 0, 0, ...uint32(crc), ...uint32(data.length), ...uint32(data.length), ...uint16(name.length), 0, 0]);
        local.push(header, name, data);
        central.push(Uint8Array.from([
            80, 75, 1, 2, 20, 0, 20, 0, 0, 8, 0, 0, 0, 0, 0, 0,
            ...uint32(crc), ...uint32(data.length), ...uint32(data.length), ...uint16(name.length),
            ...uint16(0), ...uint16(0), ...uint16(0), ...uint16(0), ...uint32(0), ...uint32(offset),
        ]), name);
        offset += header.length + name.length + data.length;
    }
    const centralLength = central.reduce((total, part) => total + part.length, 0);
    const end = Uint8Array.from([80, 75, 5, 6, 0, 0, 0, 0, ...uint16(files.length), ...uint16(files.length), ...uint32(centralLength), ...uint32(offset), 0, 0]);
    return new Blob([...local, ...central, end], { type: "application/zip" });
}
