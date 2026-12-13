import ExpoModulesCore
import UIKit

public final class SpottrTouchVisualizerModule: Module {
  public func definition() -> ModuleDefinition {
    Name("SpottrTouchVisualizer")
    View(TouchAnchor.self) {}
  }
}

// The anchor's lifetime follows the dev switch, including JS reloads. Observe
// the app window because native-stack cancels RN touches on an interactive pop.
final class TouchAnchor: ExpoView {
  private let observer = TouchObserver(target: nil, action: nil)

  override func didMoveToWindow() {
    super.didMoveToWindow()
    observer.view?.removeGestureRecognizer(observer)
    observer.dot.removeFromSuperview()
    guard let window else { return }
    observer.cancelsTouchesInView = false
    observer.delaysTouchesBegan = false
    observer.delaysTouchesEnded = false
    window.addGestureRecognizer(observer)
  }
}

private final class TouchObserver: UIGestureRecognizer {
  private weak var finger: UITouch?
  let dot: UIView = {
    let v = UIView(frame: CGRect(x: 0, y: 0, width: 30, height: 30))
    v.layer.cornerRadius = 15
    v.backgroundColor = .white
    v.isUserInteractionEnabled = false
    v.accessibilityElementsHidden = true
    v.alpha = 0
    return v
  }()

  override func canPrevent(_ other: UIGestureRecognizer) -> Bool { false }
  override func canBePrevented(by other: UIGestureRecognizer) -> Bool { false }

  override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent) {
    guard finger == nil, let first = touches.first, let view else { return }
    finger = first
    dot.layer.removeAllAnimations()
    dot.center = first.location(in: view)
    dot.alpha = 0.48
    view.addSubview(dot)
  }

  override func touchesMoved(_ touches: Set<UITouch>, with event: UIEvent) {
    guard let finger, touches.contains(finger) else { return }
    dot.center = finger.location(in: view)
  }

  override func touchesEnded(_ touches: Set<UITouch>, with event: UIEvent) {
    guard let finger, touches.contains(finger) else { return }
    dot.center = finger.location(in: view)
    state = .failed
  }

  override func touchesCancelled(_ touches: Set<UITouch>, with event: UIEvent) {
    state = .failed
  }

  override func reset() {
    super.reset()
    finger = nil
    UIView.animate(withDuration: 0.15, delay: 0, options: [.beginFromCurrentState, .curveEaseOut]) {
      self.dot.alpha = 0
    }
  }
}
