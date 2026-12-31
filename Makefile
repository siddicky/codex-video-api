BLOOD ?= $(or $(wildcard $(HOME)/.local/bin/blood),blood)
NODE ?= node
TEST_FILES = $(sort $(wildcard tests/*/*.test.mjs))

.PHONY: help check test lint build serve smoke ci
.NOTPARALLEL:

help:
	@echo 'help   list the targets (default)'
	@echo 'check  type-check the package'
	@echo 'test   run the Blood tests, then the Node tests'
	@echo 'lint   lint the package'
	@echo 'build  write bin/codex-video-api'
	@echo 'serve  start the API server'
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
	$(BLOOD) build -o bin/codex-video-api

serve:
	BLOOD="$(BLOOD)" ./run.sh serve

smoke:
	$(NODE) scripts/smoke.mjs

ci: check lint test
