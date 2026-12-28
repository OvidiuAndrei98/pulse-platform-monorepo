import ExpoModulesCore
import PassKit

public final class SpottrWalletModule: Module {
  public func definition() -> ModuleDefinition {
    Name("SpottrWallet")
    Constants {
      ["available": PKAddPassesViewController.canAddPasses()]
    }
    View(SpottrWalletButton.self) {
      Events("onAdd")
    }
  }
}

final class SpottrWalletButton: ExpoView {
  private let button = PKAddPassButton(addPassButtonStyle: .blackOutline)
  let onAdd = EventDispatcher()

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    button.addTarget(self, action: #selector(addPass), for: .touchUpInside)
    addSubview(button)
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    button.frame = bounds
  }

  @objc private func addPass() {
    onAdd([:])
  }
}
