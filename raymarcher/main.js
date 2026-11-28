
const canvas = document.getElementById('canvas');
const gl = canvas.getContext('webgl2');

const vShaderSource = `#version 300 es

in vec4 a_position;
in vec4 a_color;

out vec4 v_color;

void main() {
	gl_Position = a_position;
	v_color = a_color;
}
`;

const fShaderSource = `#version 300 es

precision highp float;
out vec4 outColor;

in vec4 v_color;

#define ASPECT_RATIO (800.f/600.f)

float map(vec3 p) {


	float big_ball = length(p - vec3(0,5,0)) - 1.f;
	float small_ball = length(p - vec3(0.4,4,0.3)) - 0.3f;
	float apple = max(big_ball, -small_ball);

	float floor = p.z + 1.f;

	return min(apple, floor);
}

vec3 grad(vec3 p) {
	vec2 h = vec2(0.001, 0);
	return normalize(vec3(
		map(p+h.xyy)-map(p-h.xyy),
		map(p+h.yxy)-map(p-h.yxy),
		map(p+h.yyx)-map(p-h.yyx)
	));
}


#define TWO_PI 6.2831852f
#define HALF_PI 1.5707963f
#define PI 3.14159265359f
#define GOLD 0.61803398875f

#define SKY vec3(0.2, 0.55, 1.0)
#define SUN (vec3(1.0, 0.9, 0.8)*10.f)

float hash(vec3 p) {
	return fract(sin(dot(p, vec3(12.9898, 78.233, 45.164))) * 43758.5453);
}

vec3 sample_hemi(float r1, float r2) {
	float h = sqrt(1. - r2*r2);
	return vec3(
		h*cos(TWO_PI*r1),
		h*sin(TWO_PI*r1),
		r2
	);
}

vec3 sample_hemi_cosine(float r1, float r2) {
    float r = sqrt(r2);
    float phi = TWO_PI * r1;
    return vec3(
        r * cos(phi),
        r * sin(phi),
        sqrt(max(0.0, 1.0 - r2))
    );
}

mat3 tangent_basis(vec3 n, vec3 up) {
	vec3 t = normalize(cross(n, up));
	vec3 b = normalize(cross(n, t));
	return mat3(t, b, n);
}

float ao(vec3 p, vec3 n) {

	mat3 t2w = tangent_basis(n, abs(n.z) < 0.9 ? vec3(0, 0, 1) : vec3(0, 1, 0));

	#define K 4
	#define STEP 0.1f

	float h1 = hash(p);
	float h2 = hash(p + vec3(123));

	float total_ao = 0.f;
	for (int i = 0; i < K; ++i) {
		float r1 = fract(float(i) / float(K) + h1);
		float r2 = fract(float(i) * GOLD + h2);
		vec3 sampleDir = sample_hemi_cosine(r1, r2);
		vec3 worldDir = t2w * sampleDir;
		vec3 samplePos = p + worldDir * STEP;

		float d = map(samplePos);

		total_ao += smoothstep(0.0, sampleDir.z * STEP, d) * (1.f / float(K));
	}

	return total_ao;
}

float shadowRay(vec3 p, vec3 l, float target_angle) {
	float t = 0.01;
	float angle = target_angle;
	for (int i = 0; i < 32; ++i) {
		float d = map(p + l * t);
		// small angle approx: atan(x) = x
		float this_angle = d / t;
		angle = min(this_angle, angle);
		t += d;
	}
	return clamp(angle / target_angle, 0.0, 1.0);
}

vec3 lin2gamma(vec3 c) {
	return sqrt(c);
}

vec3 tonemap(vec3 c) {
	return c / (c + vec3(1));
}

vec3 color_transform(vec3 c) {
	return lin2gamma(tonemap(c));
}

void main() {

	// view in camera space
	// 90 deg fov lol
	vec2 uv = (v_color.xy - vec2(0.5f, 0.5f)) * vec2(1.f, 1.f/ASPECT_RATIO);
	vec3 camView = normalize(vec3(uv, 1));


	vec3 up = vec3(0, 0, 1);
	vec3 camDirection = vec3(0, 1, 0);
	vec3 camRight = normalize(cross(up, camDirection));
	vec3 camUp = normalize(cross(camDirection, camRight));
	mat3 cam2world = mat3(
		camRight,
		camUp,
		camDirection
	);

	vec3 worldView = cam2world * camView;

	vec3 camPos = vec3(0,0,0);
	int  max_iter = 150;

	float hit_eps = 0.001;

	float t = 0.0;
	float minStep = 0.01;
	int i = 0;
	for (; i < max_iter; ++i) {
		float d = map(camPos + worldView * t);
		if (d < hit_eps) break;
		t += max(d, minStep);
	}

	if (i == max_iter) {
		outColor = vec4(color_transform(SKY), 1.0f);
		return;
	}

	t -= minStep;
	for (int i = 0; i < 10; ++i) {
		t += map(camPos + worldView * t);
	}

	vec3 pos = camPos + worldView * t;
	vec3 n = grad(pos);
	vec3 albedo = n * 0.5 + vec3(0.5);

	vec3 sunDir = normalize(vec3(0.1, -0.3, 0.9));

	vec3 radiance = vec3(0);

	radiance += SKY * ao(pos, n);
	radiance += SUN * shadowRay(pos, sunDir, 0.2f) * dot(n, sunDir);
	radiance *= albedo;

	outColor = vec4(color_transform(radiance), 1);
}
`;

function createShader(type, source) {
	const shader = gl.createShader(type);
	gl.shaderSource(shader, source);
	gl.compileShader(shader);
	const ok = gl.getShaderParameter(shader, gl.COMPILE_STATUS);
	if (!ok) {
		console.log(gl.getShaderInfoLog(shader));
		gl.deleteShader(shader);
		throw "shader failed to compile";
	}
	return shader;
}

function createProgram(vertexShader, fragmentShader) {
	const program = gl.createProgram();
	gl.attachShader(program, vertexShader);
	gl.attachShader(program, fragmentShader);
	gl.linkProgram(program);
	const ok = gl.getProgramParameter(program, gl.LINK_STATUS);
	if (!ok) {
		console.log(gl.getProgramInfoLog(program));
		gl.deleteProgram(program);
		throw "stopped";
	}
	return program;
}

const vShader = createShader(gl.VERTEX_SHADER, vShaderSource);
const fShader = createShader(gl.FRAGMENT_SHADER, fShaderSource);
const program = createProgram(vShader, fShader);


const positionAttrLoc = gl.getAttribLocation(program, "a_position");
const colorAttrLoc = gl.getAttribLocation(program, "a_color");

const vertexPositions = new Float32Array([
	-1, -1,
	+1, -1,
	-1, +1,
	+1, +1,
]);

const vertexColors = new Uint8Array([
	0, 0, 0,
	255, 0, 0,
	0, 255, 0,
	255, 255, 0,
]);

const positionBuffer = gl.createBuffer();
gl.bindBuffer(gl.ARRAY_BUFFER, positionBuffer);
gl.bufferData(gl.ARRAY_BUFFER, vertexPositions, gl.STATIC_DRAW);

const colorBuffer = gl.createBuffer();
gl.bindBuffer(gl.ARRAY_BUFFER, colorBuffer);
gl.bufferData(gl.ARRAY_BUFFER, vertexColors, gl.STATIC_DRAW);

const vao = gl.createVertexArray();
gl.bindVertexArray(vao);

gl.enableVertexAttribArray(positionAttrLoc);
gl.bindBuffer(gl.ARRAY_BUFFER, positionBuffer);
gl.vertexAttribPointer(
	positionAttrLoc,
	2,
	gl.FLOAT,
	false,
	0,
	0);

gl.enableVertexAttribArray(colorAttrLoc);
gl.bindBuffer(gl.ARRAY_BUFFER, colorBuffer);
gl.vertexAttribPointer(
	colorAttrLoc,
	3,
	gl.UNSIGNED_BYTE,
	true,
	0,
	0);


// Drawing code

gl.viewport(0, 0, gl.canvas.width, gl.canvas.height);

gl.clearColor(0.5, 0.5, 0.5, 1);
gl.clear(gl.COLOR_BUFFER_BIT);

// draw vao with the shader program we made
gl.useProgram(program);
gl.bindVertexArray(vao);
gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

