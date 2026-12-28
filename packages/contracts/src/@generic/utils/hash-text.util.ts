import { blake3 } from '@noble/hashes/blake3.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';

export const hashText = (text: string): string => bytesToHex(blake3(utf8ToBytes(text)));
