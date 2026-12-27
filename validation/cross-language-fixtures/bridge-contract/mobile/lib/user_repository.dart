import 'package:flutter/services.dart';

class UserRepository {
  static const MethodChannel _channel = MethodChannel('com.example.app/users');

  Future<String> fetchUser(String id) async {
    final result = await _channel.invokeMethod('getUser', {'id': id});
    return result as String;
  }
}
