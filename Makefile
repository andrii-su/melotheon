# One-command entry points. Each target only calls the npm scripts and the
# setup script, which hold the real logic (see docs/try-ai-render.md).
#
#   make setup [MODEL=q8_0|bf16]  install dependencies and the local render engine (resumable)
#   make dev                      the app plus the render companion
#   make doctor                   check everything local rendering needs

.PHONY: help setup dev doctor

help:
	@sed -n '4,6p' Makefile | sed 's/^# *//'

setup:
	npm ci
	scripts/setup-render-mac.sh $(if $(MODEL),--model $(MODEL))

# The dev server starts the companion with itself and stops it on exit.
dev:
	MELOTHEON_COMPANION=auto npm run dev

doctor:
	npm run render-doctor
