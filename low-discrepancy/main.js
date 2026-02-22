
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
const MAX_POINT_COUNT = 10000;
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
	const R = 2;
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
	const STEPS_PER_CHECK = 500;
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

function downscaleCanvas(srcCanvas) {
	const halfW = srcCanvas.width >> 1;
	const halfH = srcCanvas.height >> 1;

	const smallCanvas = document.createElement("canvas");
	smallCanvas.width = halfW;
	smallCanvas.height = halfH;
	const smallCtx = smallCanvas.getContext("2d");

	// Enable smoothing for proper downscale
	smallCtx.imageSmoothingEnabled = true;
	smallCtx.imageSmoothingQuality = "low";

	// Downscale to half size
	smallCtx.drawImage(srcCanvas, 0, 0, halfW, halfH);

	return {
		canvas: smallCanvas,
		context: smallCtx,
		width: halfW,
		height: halfH
	};
}

function upscaleCanvas(smallCanvas, dstCanvas, width, height) {
	const dstCtx = dstCanvas.getContext("2d");

	// Upscale back to full size
	dstCtx.imageSmoothingEnabled = true;
	dstCtx.imageSmoothingQuality = "low";
	dstCtx.clearRect(0, 0, width, height);
	dstCtx.drawImage(smallCanvas, 0, 0, width, height);
}

function convolve1DAlpha(srcImageData, dstImageData, width, height, kernel, isVertical) {
	const readData = srcImageData.data;
	const writeData = dstImageData.data;

	const kernelSize = kernel.length;
	const kernelRadius = Math.floor(kernelSize / 2);

	if (isVertical) {
		for (let i = 0; i < height; ++i) {
			for (let j = 0; j < width; ++j) {

				const baseIndex = (i * width + j) * 4;

				let v = 0;

				for (let k = 0; k < kernelSize; ++k) {
					const offset = k - kernelRadius;
					const i_ = Math.min(Math.max(i + offset, 0), height - 1);

					v += readData[(i_ * width + j) * 4 + 3] * kernel[k];
				}

				writeData[baseIndex + 3] = v;

				// RGB = 0
				writeData[baseIndex + 0] = 0;
				writeData[baseIndex + 1] = 0;
				writeData[baseIndex + 2] = 0;
			}
		}
	} else {
		for (let i = 0; i < height; ++i) {
			for (let j = 0; j < width; ++j) {

				const baseIndex = (i * width + j) * 4;

				let v = 0;

				for (let k = 0; k < kernelSize; ++k) {
					const offset = k - kernelRadius;
					const j_ = Math.min(Math.max(j + offset, 0), width - 1);

					v += readData[(i * width + j_) * 4 + 3] * kernel[k];
				}

				writeData[baseIndex + 3] = v;

				// RGB = 0
				writeData[baseIndex + 0] = 0;
				writeData[baseIndex + 1] = 0;
				writeData[baseIndex + 2] = 0;
			}
		}
	}
}

function blurPassAlpha(srcImageData, dstImageData, width, height, dx) {
	const readData = srcImageData.data;
	const writeData = dstImageData.data;

	const oi = [0, +dx, +dx, -dx, -dx];
	const oj = [0, +dx, -dx, +dx, -dx];

	for (let i = 0; i < height; ++i) {
		for (let j = 0; j < width; ++j) {

			const baseIndex = (i * width + j) * 4;

			// Only blur alpha channel
			const t = 0.75;
			let v = t * readData[(i * width + j) * 4 + 3];

			for (let k = 1; k < 5; ++k) {
				const i_ = Math.min(Math.max(i + oi[k], 0), height - 1);
				const j_ = Math.min(Math.max(j + oj[k], 0), width - 1);

				v += readData[(i_ * width + j_) * 4 + 3];
			}

			writeData[baseIndex + 3] = v * (1 / (4.0 + t));

			// RGB = 0 (as in original)
			writeData[baseIndex + 0] = 0;
			writeData[baseIndex + 1] = 0;
			writeData[baseIndex + 2] = 0;
		}
	}
}

function processCanvas(srcCanvas, dstCanvas) {
	const width = srcCanvas.width;
	const height = srcCanvas.height;

	if (dstCanvas.width !== width) dstCanvas.width = width;
	if (dstCanvas.height !== height) dstCanvas.height = height;

	const gaussianKernel = [0.05448868, 0.24420134, 0.40261995, 0.24420134, 0.05448868];

	// Downscale to half size
	const { canvas: smallCanvas1, context: smallCtx1, width: halfW1, height: halfH1 } = downscaleCanvas(srcCanvas);

	// Read the smaller image
	let bufferA1 = smallCtx1.getImageData(0, 0, halfW1, halfH1);
	let bufferB1 = smallCtx1.createImageData(halfW1, halfH1);

	convolve1DAlpha(bufferA1, bufferB1, halfW1, halfH1, gaussianKernel, false);
	convolve1DAlpha(bufferB1, bufferA1, halfW1, halfH1, gaussianKernel, true);

	smallCtx1.putImageData(bufferA1, 0, 0);

	const { canvas: smallCanvas2, context: smallCtx2, width: halfW2, height: halfH2 } = downscaleCanvas(smallCanvas1);

	let bufferA2 = smallCtx2.getImageData(0, 0, halfW2, halfH2);
	let bufferB2 = smallCtx2.createImageData(halfW2, halfH2);

	convolve1DAlpha(bufferA2, bufferB2, halfW2, halfH2, gaussianKernel, false);
	convolve1DAlpha(bufferB2, bufferA2, halfW2, halfH2, gaussianKernel, true);

	smallCtx2.putImageData(bufferA2, 0, 0);

	// Upscale back to full size
	upscaleCanvas(smallCanvas2, dstCanvas, width, height);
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
