import Flutter

class UserChannel {
    func configure(messenger: FlutterBinaryMessenger) {
        let channel = FlutterMethodChannel(name: "com.example.app/users", binaryMessenger: messenger)
        channel.setMethodCallHandler { (call, result) in
            if call.method == "getUser" { result("user") }
        }
    }
}
