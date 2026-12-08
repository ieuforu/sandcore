.PHONY: wasm test dev typecheck build clean

wasm:
	mkdir -p public
	zig build-exe wasm/sim.zig -target wasm32-freestanding -O ReleaseSmall -fno-entry -rdynamic -fstrip -femit-bin=public/sim.wasm

test:
	zig test wasm/sim.zig

dev: wasm
	pnpm dev

typecheck:
	pnpm typecheck

build:
	pnpm build

clean:
	rm -rf dist public/sim.wasm
