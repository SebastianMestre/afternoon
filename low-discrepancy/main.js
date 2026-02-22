
class Halton {
	constructor(base) {
		this.base = base;
		this.digits = [ 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0 ];
	}

	get() {
		this.step();
		let result = 0;
		const ib = 1/this.base;
		let pot = 1;
		for (let i = 0; i < this.digits.length; ++i) {
			pot *= ib;
			result += this.digits[i] * pot;
		}
		return result;
	}

	step() {
		let i = 0;
		while (true) {
			this.digits[i] += 1;
			if (this.digits[i] == this.base) {
				this.digits[i] = 0;
				i += 1;
			} else {
				break;
			}
		}
	}
}

class Sobol2D {
	constructor(bits = 32) {
		this.bits = bits;
		this.index = 0;

		this.x = 0;
		this.y = 0;

		this.Vx = new Uint32Array(bits);
		this.Vy = new Uint32Array(bits);

		// Dimension 1 direction numbers
		for (let i = 0; i < bits; ++i) {
			this.Vx[i] = 1 << (31 - i);
		}

		// Dimension 2 direction numbers
		// Using polynomial x^3 + x + 1
		let m = [1, 3, 5]; // initial direction numerators
		for (let i = 0; i < 3; ++i) {
			this.Vy[i] = m[i] << (31 - i);
		}

		for (let i = 3; i < bits; ++i) {
			this.Vy[i] =
				this.Vy[i - 3] ^
				(this.Vy[i - 3] >>> 3);
		}
	}

	get() {
		const result = [
			this.x / 0x100000000,
			this.y / 0x100000000
		];
		this.step();
		return result;
	}

	step() {
		let i = this.index;
		let c = 0;

		while (i & 1) {
			i >>= 1;
			c++;
		}

		this.x ^= this.Vx[c];
		this.y ^= this.Vy[c];

		this.index++;
	}
}


const canvas = document.getElementById('canvas');
const blurCanvas = document.getElementById('blurred');
const ctx = canvas.getContext('2d');

const inpMethod = document.getElementById('inpMethod');

inpMethod.addEventListener('change', update);

let method;
const FRAME_TIME_TARGET = 16;
const MAX_POINT_COUNT = 100000;
let pointCount = 0;
let haltons = {};
let sobol = null;

function update() {
	method = inpMethod.value;
	console.log(method);

	if (method == 'halton') {
		haltons[2] = new Halton(2);
		haltons[3] = new Halton(3);
	}
	if (method == 'sobol') {
		sobol = new Sobol2D();
	}
	pointCount = 0;
	ctx.clearRect(0, 0, canvas.width, canvas.height);

}

function dot(x, y) {
	const R = 1;
	ctx.fillRect(x * canvas.width - R, y * canvas.height - R, 2 * R, 2 * R);
}

const GOLD = (1 + Math.sqrt(5)) / 2;

const PLASTIC = 1.324717957244745826;

function generatePoint(i) {
	if (method == 'uniform') {
		return {
			x: Math.random(),
			y: Math.random(),
		};
	} else if (method == 'golden') {
		return {
			x: (i * GOLD) % 1,
			y: (i / MAX_POINT_COUNT),
		};
	} else if (method == 'lattice') {
		return {
			x: (i * PLASTIC) % 1,
			y: (i * PLASTIC ** 2) % 1,
		};
	} else if (method == 'halton') {
		return {
			x: haltons[2].get(),
			y: haltons[3].get(),
		};
	} else if (method == 'sobol') {
		const [x, y] = sobol.get();
		return { x: x + 0.5, y: y + 0.5 };
	}
}

function draw() {
	const STEPS_PER_CHECK = 1;
	const t0 = performance.now();

	processCanvas(canvas, blurCanvas);

	let budget = 0;
	let firstRun = true;

	while (true) {

		if (pointCount >= MAX_POINT_COUNT) {
			break;
		}

		if (budget <= 0) {
			if (firstRun || performance.now() - t0 < FRAME_TIME_TARGET - 1) {
				// budget extension
				budget = STEPS_PER_CHECK;
			} else {
				break;
			}
		}

		firstRun = false;

		const point = generatePoint(pointCount);
		dot(point.x, point.y);
		pointCount++;

		budget--;
	}

	const t1 = performance.now();
}

function processCanvas(srcCanvas, dstCanvas, passes = 4) {
	const width = srcCanvas.width;
	const height = srcCanvas.height;

	const halfW = width >> 1;
	const halfH = height >> 1;

	if (dstCanvas.width !== width) dstCanvas.width = width;
	if (dstCanvas.height !== height) dstCanvas.height = height;

	const srcCtx = srcCanvas.getContext("2d");
	const dstCtx = dstCanvas.getContext("2d");

	// --- Create offscreen canvas for 2x downscale ---
	const smallCanvas = document.createElement("canvas");
	smallCanvas.width = halfW;
	smallCanvas.height = halfH;
	const smallCtx = smallCanvas.getContext("2d");

	// Enable smoothing for proper downscale
	smallCtx.imageSmoothingEnabled = true;
	smallCtx.imageSmoothingQuality = "low";

	// Downscale 600x600 → 300x300
	smallCtx.drawImage(srcCanvas, 0, 0, halfW, halfH);

	// Read only the smaller image
	let bufferA = smallCtx.getImageData(0, 0, halfW, halfH);
	let bufferB = smallCtx.createImageData(halfW, halfH);

	for (let pass = 0; pass < passes; pass++) {

		const readData = bufferA.data;
		const writeData = bufferB.data;

		const dx = pass + 1;

		const oi = [0, +dx, +dx, -dx, -dx];
		const oj = [0, +dx, -dx, +dx, -dx];

		for (let i = 0; i < halfH; ++i) {
			for (let j = 0; j < halfW; ++j) {

				const baseIndex = (i * halfW + j) * 4;

				// Only blur alpha channel (as in your code)
				const t = 0.75;
				let v = t * readData[(i * halfW + j) * 4 + 3];

				for (let k = 1; k < 5; ++k) {
					const i_ = Math.min(Math.max(i + oi[k], 0), halfH - 1);
					const j_ = Math.min(Math.max(j + oj[k], 0), halfW - 1);

					v += readData[(i_ * halfW + j_) * 4 + 3];
				}

				// writeData[baseIndex + 3] = v * 0.25;
				writeData[baseIndex + 3] = v * (1 / (4.0 + t))

				// RGB = 0 (as in original)
				writeData[baseIndex + 0] = 0;
				writeData[baseIndex + 1] = 0;
				writeData[baseIndex + 2] = 0;
			}
		}

		// Ping-pong
		let tmp = bufferA;
		bufferA = bufferB;
		bufferB = tmp;
	}

	// Write blurred small image back
	smallCtx.putImageData(bufferA, 0, 0);

	// Upscale back to full size
	dstCtx.imageSmoothingEnabled = true;
	dstCtx.imageSmoothingQuality = "low";
	dstCtx.clearRect(0, 0, width, height);
	dstCtx.drawImage(smallCanvas, 0, 0, width, height);
}

/*
function processCanvas(srcCanvas, dstCanvas, passes = 5) {
	const width = srcCanvas.width;
	const height = srcCanvas.height;

	if (dstCanvas.width !== width) dstCanvas.width = width;
	if (dstCanvas.height !== height) dstCanvas.height = height;

	const srcCtx = srcCanvas.getContext("2d");
	const dstCtx = dstCanvas.getContext("2d");

	// Initial read buffer from source canvas
	let bufferA = srcCtx.getImageData(0, 0, width, height);
	let bufferB = dstCtx.createImageData(width, height);

	for (let pass = 0; pass < passes; pass++) {

		const readData = bufferA.data;
		const writeData = bufferB.data;

		function get(i, j, c) {
		}

		function put(i, j, c, x) {
			writeData[(i * width + j) * 4 + c] = x;
		}

		const dx = pass + 1;
		const oi = [0, +dx, +dx, -dx, -dx];
		const oj = [0, +dx, -dx, +dx, -dx];
		for (let i = 0; i < height; ++i) {
			for (let j = 0; j < width; ++j) {
				for (let c = 3; c < 4; ++c) {

					let v = 0;

					for (let idx = 1; idx < 5; ++idx) {
						const i_ = Math.min(Math.max(i + oi[idx], 0), height);
						const j_ = Math.min(Math.max(j + oj[idx], 0), width);
						v += readData[(i_ * width + j_) * 4 + c];
					}

					v /= 4;

					writeData[(i * width + j) * 4 + c] = v;
				}
				writeData[(i * width + j) * 4 + 0] = 0;
				writeData[(i * width + j) * 4 + 1] = 0;
				writeData[(i * width + j) * 4 + 2] = 0;
			}
		}

		// Swap read/write buffers (ping-pong)
		let tmp = bufferA;
		bufferA = bufferB;
		bufferB = tmp;
	}

	// After final swap, result is in bufferA
	dstCtx.putImageData(bufferA, 0, 0);
}
*/


setInterval(draw, FRAME_TIME_TARGET);

update();
