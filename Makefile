BLOOD ?= $(or $(wildcard $(HOME)/.local/bin/blood),blood)
NODE ?= node
PROGRAM ?= bin/codex-video-api
TEST_FILES = $(sort $(wildcard tests/*/*.test.mjs))

.PHONY: help check test lint build serve smoke ci
.NOTPARALLEL:

help:
	@echo 'help   list the targets (default)'
	@echo 'check  type-check the package'
	@echo 'test   run the Blood tests, then the Node tests'
	@echo 'lint   lint the package'
	@echo 'build  compile bin/codex-video-api'
	@echo 'serve  build and start the API server'
	@echo 'smoke  check a running server'
	@echo 'ci     run check, lint and test'

check:
	$(BLOOD) check

test:
	$(BLOOD) test
	$(NODE) --test --test-concurrency=1 $(TEST_FILES)

lint:
	$(BLOOD) lint

build:
	$(BLOOD) build -o $(PROGRAM)

serve: build
	$(PROGRAM) serve

smoke:
	$(NODE) scripts/smoke.mjs

ci: check lint test
