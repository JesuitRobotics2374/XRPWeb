/** Ends every status the upload script sends, so a status is never read half-arrived. */
export const UPLOAD_MARK = '##XRPSAVE##';

/** Added to a file's name while its new contents are being received. */
const TEMP_SUFFIX = '.xrptmp';

/** crc32 - the same checksum as MicroPython's binascii.crc32 */
export function crc32(bytes: Uint8Array): number {
    let crc = 0xffffffff;
    for (const byte of bytes) {
        crc ^= byte;
        for (let bit = 0; bit < 8; bit++) {
            crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
        }
    }
    return (crc ^ 0xffffffff) >>> 0;
}

/**
 * pythonString - a Python literal for any string. ASCII only, because
 * Bluetooth sends one byte per character.
 */
export function pythonString(value: string): string {
    return JSON.stringify(value).replace(
        /[\u007f-\u{10ffff}]/gu,
        (char) => `\\U${char.codePointAt(0)!.toString(16).padStart(8, '0')}`,
    );
}

/**
 * uploadScript - the MicroPython program that receives a file.
 *
 * The data goes into a temporary file, which replaces the real one only after
 * it has been read back and its checksum matches. rename() replaces the old
 * file in one step on the XRP's filesystem (littlefs), so there is always a
 * complete copy: the old one or the new one.
 *
 * It answers "started", then "saved" or "failed <reason>", each followed by
 * UPLOAD_MARK. Once started it reads every block even after an error, because
 * anything left over would be typed into the REPL.
 */
export function uploadScript(path: string, bytes: Uint8Array, blockSize: number): string {
    return `import binascii, micropython, os, sys, time
blocksize = ${blockSize}
byte_count_to_read = ${bytes.length}
expected_crc = ${crc32(bytes)}
target = ${pythonString(path)}
temp = ${pythonString(path + TEMP_SUFFIX)}
def say(status):
 sys.stdout.write(status + ' ${UPLOAD_MARK}')
def verified():
 if os.stat(temp)[6] != byte_count_to_read:
  return False
 if not hasattr(binascii, 'crc32'):
  return True
 crc = 0
 buf = bytearray(1024)
 with open(temp, 'rb') as f:
  while True:
   n = f.readinto(buf)
   if not n:
    return crc == expected_crc
   crc = binascii.crc32(memoryview(buf)[:n], crc)
def receive():
 try:
  f = open(temp, 'wb')
 except OSError as e:
  return e.args[0]
 say('started')
 error = None
 left = byte_count_to_read
 buf = bytearray(blocksize)
 while True:
  sys.stdin.buffer.readinto(buf, blocksize)
  if error is None:
   try:
    f.write(memoryview(buf)[:max(0, min(left, blocksize))])
   except OSError as e:
    error = e.args[0]
  left -= blocksize
  if left <= 0:
   break
 try:
  f.close()
  if error is None:
   if verified():
    os.rename(temp, target)
   else:
    error = 'damaged'
 except OSError as e:
  if error is None:
   error = e.args[0]
 if error is not None:
  try:
   os.remove(temp)
  except OSError:
   pass
 return error
micropython.kbd_intr(-1)
time.sleep(0.035)
try:
 error = receive()
finally:
 micropython.kbd_intr(3)
say('saved' if error is None else 'failed ' + str(error))
`;
}
