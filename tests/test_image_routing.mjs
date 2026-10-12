import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const source = await readFile(new URL('../extension/image-request.js', import.meta.url));
const {imageRequest} = await import(`data:text/javascript;base64,${source.toString('base64')}`);
const cases = [
    ['Generate an image of a lighthouse', 'a lighthouse'],
    ['Generate a realistic image of a landscape with grass on the front but an big icy mountain far away on the background',
        'realistic image of a landscape with grass on the front but an big icy mountain far away on the background'],
    ['Create a highly detailed cinematic illustration of a robot', 'highly detailed cinematic illustration of a robot'],
    ['Can you please generate a photorealistic photograph of a snowy mountain?', 'photorealistic photograph of a snowy mountain?'],
    ['Generate a black-and-white landscape image of a valley', 'black-and-white landscape image of a valley'],
    ['Genera una imagen de un faro', 'un faro'],
    ['Puedes crear una hermosa imagen de un bosque', 'hermosa imagen de un bosque'],
    ['/image a realistic landscape with mountains', 'a realistic landscape with mountains'],
    ['How do I generate an image?', null],
    ['Explain how to create a realistic image of a mountain', null],
    ['Create a Python script to generate an image', null],
    ['Generate a prompt for a realistic image of a mountain', null],
    ['Render an artistic picture of a planet', 'artistic picture of a planet'],
    ['Generate a realistic image', null],
];
for (const [message, expected] of cases) assert.equal(imageRequest(message), expected, message);
console.log(`${cases.length} image-routing cases passed.`);
