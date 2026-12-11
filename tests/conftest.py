"""In-process contract tests with an explicit GenLayer boundary double.

The StudioNet runner exercises the real SDK, storage, web and consensus.
This double drives the same public methods and both nondeterministic callbacks.
"""
from contextlib import contextmanager
import importlib.util
from pathlib import Path
import re
import sys
from types import ModuleType, SimpleNamespace

import pytest


class UserError(Exception):
    pass


class Return:
    def __init__(self, calldata):
        self.calldata = calldata


def public(method):
    return method


class ContractVm:
    def __init__(self):
        self.sender = "0x" + "1" * 40
        self.mocks = []
        self.validator = None
        self.proposal = None

    @property
    def sender_address(self):
        return SimpleNamespace(as_hex=self.sender)

    def mock_web(self, pattern, response):
        self.mocks.append((pattern, response))

    def clear_mocks(self):
        self.mocks.clear()

    def fetch(self, url):
        for pattern, response in reversed(self.mocks):
            if re.fullmatch(pattern, url):
                return SimpleNamespace(status=response["status"], body=response["body"].encode())
        raise OSError("Simulated transport failure")

    def run_nondet(self, leader, validator):
        self.proposal = leader()
        self.validator = validator
        assert validator(Return(self.proposal)), "Equivalent local validator rejected proposal"
        return self.proposal

    def run_validator(self, *, leader_result=None):
        return self.validator(Return(self.proposal if leader_result is None else leader_result))

    @contextmanager
    def prank(self, sender):
        previous = self.sender
        self.sender = sender
        try:
            yield
        finally:
            self.sender = previous

    def expect_revert(self, message):
        return pytest.raises(UserError, match=re.escape(message))


@pytest.fixture
def contract_vm():
    return ContractVm()


@pytest.fixture
def alice():
    return "0x" + "a" * 40


@pytest.fixture
def bob():
    return "0x" + "b" * 40


@pytest.fixture
def deploy_contract(contract_vm, monkeypatch):
    def deploy(path, *args):
        genlayer = ModuleType("genlayer")
        genlayer.u32 = int
        genlayer.TreeMap = dict
        genlayer.gl = SimpleNamespace(
            Contract=object,
            message=contract_vm,
            public=SimpleNamespace(view=public, write=public),
            nondet=SimpleNamespace(web=SimpleNamespace(get=contract_vm.fetch)),
            vm=SimpleNamespace(UserError=UserError, Return=Return, run_nondet_unsafe=contract_vm.run_nondet),
        )
        monkeypatch.setitem(sys.modules, "genlayer", genlayer)
        spec = importlib.util.spec_from_file_location("incident_relay_under_test", Path(path))
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        contract = module.IncidentRelay(*args)
        contract.incidents = {}
        contract.revisions = {}
        contract.snapshots = {}
        return contract

    return deploy
