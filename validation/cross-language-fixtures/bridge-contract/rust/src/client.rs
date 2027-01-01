use tonic::transport::Channel;

pub async fn call(mut client: GreeterClient<Channel>, name: String) -> Result<(), Box<dyn std::error::Error>> {
    let response = client.say_hello(HelloRequest { name }).await?;
    let _ = response.into_inner().message;
    Ok(())
}
